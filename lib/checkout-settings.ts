/**
 * Checkout options the shop owner controls from the admin.
 *
 * Stored in site_settings under CHECKOUT_SETTINGS_KEY. Safe to import from the
 * browser and the server: the checkout page reads it to decide what to show,
 * and the payment route reads it again so the choice is enforced on the server.
 */

export const CHECKOUT_SETTINGS_KEY = 'checkout_options';
export const CHECKOUT_SETTINGS_CATEGORY = 'checkout';

export interface CheckoutSettings {
  /** Shoppers may pay 50% at checkout and the balance later. */
  half_payment_enabled: boolean;
}

/** Nothing saved yet means every order is paid in full. */
export const DEFAULT_CHECKOUT_SETTINGS: CheckoutSettings = {
  half_payment_enabled: false,
};

/**
 * Parse checkout_options from site_settings.value. Accepts the stored object
 * or a JSON string of it. Anything missing, malformed or not exactly `true`
 * reads as off, so a bad row can never switch the deposit option on.
 */
export function parseCheckoutSettings(value: unknown): CheckoutSettings {
  let parsed: unknown = value;

  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return { ...DEFAULT_CHECKOUT_SETTINGS };
    }
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return {
      half_payment_enabled:
        (parsed as { half_payment_enabled?: unknown }).half_payment_enabled === true,
    };
  }

  return { ...DEFAULT_CHECKOUT_SETTINGS };
}
