'use server';

import { verifyAdminToken } from '@/lib/auth';
import { sendSMS } from '@/lib/notifications';

export async function testSmsAction(phone: string, message: string, authToken: string) {
    // SECURITY: Verify admin authentication before allowing SMS sending
    const auth = await verifyAdminToken(authToken);
    if (!auth.authenticated) {
        return {
            success: false,
            error: 'Only an admin can send a test text. Sign in again and retry.'
        };
    }

    // Validate before anything is sent, so an empty or half-typed form never reaches the SMS service.
    const digits = typeof phone === 'string' ? phone.replace(/\D/g, '') : '';
    const validPhone = /^0\d{9}$/.test(digits) || /^233\d{9}$/.test(digits) || /^\d{9}$/.test(digits);
    if (!validPhone) {
        return { success: false, error: 'Enter a full Ghana phone number, for example 0241234567.' };
    }
    const text = typeof message === 'string' ? message.trim() : '';
    if (!text) {
        return { success: false, error: 'Type a message to send.' };
    }
    if (text.length > 1000) {
        return { success: false, error: 'The message is too long. Keep it under 1,000 characters.' };
    }

    const recipient = '+' + (digits.startsWith('0') ? '233' + digits.slice(1) : digits.length === 9 ? '233' + digits : digits);

    try {
        // Uses the same sender as real order texts, so the test shows what customers would get.
        const result: any = await sendSMS({ to: recipient, message: text });
        if (!result) {
            return {
                success: false,
                error: 'The SMS service did not accept the message. Check the SMS balance and try again.',
                formattedPhone: recipient,
            };
        }
        return {
            success: result.status === 1,
            result,
            formattedPhone: recipient,
        };
    } catch (error: any) {
        console.error('[Test SMS] Error:', error?.message);
        return {
            success: false,
            error: 'The test text could not be sent. Please try again.',
            formattedPhone: recipient,
        };
    }
}
