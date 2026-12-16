/**
 * The link between the browser and the label printer: USB, Bluetooth (low
 * energy) or a paired Bluetooth / serial port. Only one printer is connected
 * at a time, and it stays connected while the admin tab is open.
 */

export type DirectMethod = 'usb' | 'bluetooth' | 'serial';

export type PrinterLink = {
  method: DirectMethod;
  name: string;
  write: (bytes: Uint8Array, onProgress?: (sent: number, total: number) => void) => Promise<void>;
  close: () => Promise<void>;
};

/** An error with a message that is safe to show to shop staff as it is. */
export class PrinterError extends Error {}

/** Services that Xprinter and similar Bluetooth printers use to take print data. */
const BLE_PRINT_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];
const SERIAL_PORT_PROFILE = '00001101-0000-1000-8000-00805f9b34fb';

let current: PrinterLink | null = null;

export const connectedPrinter = () => current;

const nav = () => navigator as any;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** True when the person closed the browser's device picker without choosing. */
function isCancel(err: unknown) {
  const name = (err as any)?.name;
  return name === 'NotFoundError' || name === 'AbortError';
}

// ---------------------------------------------------------------- USB

async function openUsb(device: any): Promise<PrinterLink> {
  try {
    if (!device.opened) await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
  } catch {
    throw new PrinterError(
      'The printer was found but could not be opened. On Windows, choose "Print window" in the printer set-up instead.'
    );
  }

  // Use the printer interface (class 7) when there is one, otherwise any that can take data.
  const candidates: { iface: number; alt: number; endpoint: number; isPrinter: boolean }[] = [];
  for (const iface of device.configuration.interfaces) {
    for (const alt of iface.alternates) {
      const out = alt.endpoints.find((e: any) => e.direction === 'out' && e.type === 'bulk');
      if (!out) continue;
      candidates.push({
        iface: iface.interfaceNumber,
        alt: alt.alternateSetting,
        endpoint: out.endpointNumber,
        isPrinter: alt.interfaceClass === 7,
      });
    }
  }
  const target = candidates.find((c) => c.isPrinter) || candidates[0];
  if (!target) throw new PrinterError('That USB device is not a printer.');

  try {
    await device.claimInterface(target.iface);
    if (target.alt) await device.selectAlternateInterface(target.iface, target.alt);
  } catch {
    throw new PrinterError(
      'Another program is using the printer. On Windows, choose "Print window" in the printer set-up instead.'
    );
  }

  const endpoint = target.endpoint;
  const iface = target.iface;
  return {
    method: 'usb',
    name: device.productName || 'USB printer',
    async write(bytes, onProgress) {
      const size = 8192;
      for (let at = 0; at < bytes.length; at += size) {
        const result = await device.transferOut(endpoint, bytes.subarray(at, at + size));
        if (result.status !== 'ok') throw new PrinterError('The printer stopped taking data. Check the paper and the cable.');
        onProgress?.(Math.min(at + size, bytes.length), bytes.length);
      }
    },
    async close() {
      try {
        await device.releaseInterface(iface);
        await device.close();
      } catch {
        // Already unplugged.
      }
    },
  };
}

async function connectUsb(showAll: boolean): Promise<PrinterLink> {
  if (!nav().usb) throw new PrinterError('This browser cannot use USB printers. Use Chrome.');
  const device = await nav().usb.requestDevice({ filters: showAll ? [] : [{ classCode: 7 }] });
  return openUsb(device);
}

// ---------------------------------------------------------------- Bluetooth (low energy)

async function connectBluetooth(): Promise<PrinterLink> {
  if (!nav().bluetooth) throw new PrinterError('This browser cannot use Bluetooth printers. Use Chrome on Android or a computer.');
  const device = await nav().bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_PRINT_SERVICES });

  let characteristic: any = null;
  try {
    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();
    for (const service of services) {
      const characteristics = await service.getCharacteristics();
      characteristic =
        characteristics.find((c: any) => c.properties.writeWithoutResponse) ||
        characteristics.find((c: any) => c.properties.write) ||
        null;
      if (characteristic) break;
    }
  } catch {
    characteristic = null;
  }
  if (!characteristic) {
    try {
      device.gatt.disconnect();
    } catch {
      // Not connected.
    }
    throw new PrinterError(
      'Connected, but this device does not accept print data over Bluetooth this way. Pair the printer in the phone\'s Bluetooth settings and choose "Paired Bluetooth", or use the USB cable.'
    );
  }

  const withResponse = !characteristic.properties.writeWithoutResponse;
  const send = (chunk: Uint8Array) =>
    withResponse ? characteristic.writeValueWithResponse(chunk) : characteristic.writeValueWithoutResponse(chunk);

  let chunkSize = 180;
  return {
    method: 'bluetooth',
    name: device.name || 'Bluetooth printer',
    async write(bytes, onProgress) {
      if (!device.gatt.connected) await device.gatt.connect();
      for (let at = 0; at < bytes.length; ) {
        const chunk = bytes.subarray(at, at + chunkSize);
        try {
          await send(chunk);
        } catch (err) {
          // Some printers only take 20 bytes at a time.
          if (chunkSize > 20) {
            chunkSize = 20;
            continue;
          }
          throw new PrinterError('The Bluetooth connection dropped. Move closer to the printer and try again.');
        }
        at += chunk.length;
        onProgress?.(at, bytes.length);
        // Without a reply from the printer, leave it a moment to keep up.
        if (!withResponse) await pause(chunkSize > 20 ? 12 : 4);
      }
    },
    async close() {
      try {
        device.gatt.disconnect();
      } catch {
        // Already off.
      }
    },
  };
}

// ---------------------------------------------------------------- Paired Bluetooth / serial port

async function openSerial(port: any): Promise<PrinterLink> {
  try {
    await port.open({ baudRate: 115200 });
  } catch (err: any) {
    if (err?.name !== 'InvalidStateError') {
      throw new PrinterError('The printer port could not be opened. Check that the printer is on and paired.');
    }
    // InvalidStateError: the port is already open, which is fine.
  }
  return {
    method: 'serial',
    name: 'Paired printer',
    async write(bytes, onProgress) {
      const writer = port.writable.getWriter();
      try {
        const size = 2048;
        for (let at = 0; at < bytes.length; at += size) {
          await writer.write(bytes.subarray(at, at + size));
          onProgress?.(Math.min(at + size, bytes.length), bytes.length);
        }
      } catch {
        throw new PrinterError('The printer stopped taking data. Check that it is on and in range.');
      } finally {
        writer.releaseLock();
      }
    },
    async close() {
      try {
        await port.close();
      } catch {
        // Already closed.
      }
    },
  };
}

async function connectSerial(): Promise<PrinterLink> {
  if (!nav().serial) throw new PrinterError('This browser cannot use paired printers. Use Chrome.');
  const port = await nav().serial.requestPort({ allowedBluetoothServiceClassIds: [SERIAL_PORT_PROFILE] });
  return openSerial(port);
}

// ---------------------------------------------------------------- Public

/**
 * Opens the browser's own device picker and connects to the printer chosen.
 * Must be called from a click. Returns null when the picker was closed.
 */
export async function connectPrinter(method: DirectMethod, opts: { showAllUsb?: boolean } = {}): Promise<PrinterLink | null> {
  try {
    const link =
      method === 'usb' ? await connectUsb(!!opts.showAllUsb) : method === 'bluetooth' ? await connectBluetooth() : await connectSerial();
    if (current && current !== link) await current.close();
    current = link;
    return link;
  } catch (err) {
    if (isCancel(err)) return null;
    if (err instanceof PrinterError) throw err;
    if ((err as any)?.name === 'SecurityError') {
      throw new PrinterError('The browser blocked the printer. Open the admin in Chrome, not inside another app.');
    }
    throw new PrinterError('Could not connect to the printer. Check that it is switched on, then try again.');
  }
}

/**
 * Reconnects, without asking, to a USB or paired printer this browser was
 * allowed to use before. Bluetooth low energy always has to be picked again.
 */
export async function reconnectPrinter(method: DirectMethod): Promise<PrinterLink | null> {
  if (current?.method === method) return current;
  try {
    if (method === 'usb' && nav().usb) {
      const devices = await nav().usb.getDevices();
      if (devices.length === 1) current = await openUsb(devices[0]);
    } else if (method === 'serial' && nav().serial) {
      const ports = await nav().serial.getPorts();
      if (ports.length === 1) current = await openSerial(ports[0]);
    }
  } catch {
    // Not reachable right now: the person can connect by hand.
  }
  return current?.method === method ? current : null;
}

export async function disconnectPrinter() {
  if (!current) return;
  const link = current;
  current = null;
  await link.close();
}

export async function sendToPrinter(bytes: Uint8Array, onProgress?: (sent: number, total: number) => void) {
  if (!current) throw new PrinterError('The printer is not connected.');
  try {
    await current.write(bytes, onProgress);
  } catch (err) {
    // A failed send usually means the printer went away, so start clean next time.
    const link = current;
    current = null;
    await link?.close();
    if (err instanceof PrinterError) throw err;
    throw new PrinterError('The printer did not answer. Check that it is on and connected, then try again.');
  }
}
