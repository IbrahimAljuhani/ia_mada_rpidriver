/** @odoo-module */

import { PaymentScreen } from "@point_of_sale/app/screens/payment_screen/payment_screen";
import { patch } from "@web/core/utils/patch";

/**
 * PaymentScreen patches for mada_rpidriver terminal.
 *
 * Three behaviours are added on top of the standard PaymentScreen:
 *
 *  1. sendPaymentRequest  — locks the screen while the terminal is processing,
 *                           auto-validates the order when payment succeeds and
 *                           auto_validate_terminal_payment is enabled in POS config.
 *
 *  2. deletePaymentLine   — sends a cancel command to RPiDriver before removing
 *                           a payment line that is still in progress (waiting / waitingCard).
 *
 *  3. handleManualMadaPayment — entry point for the manual approval-code fallback.
 */
patch(PaymentScreen.prototype, {

    // ── Send payment ──────────────────────────────────────────────────────────

    async sendPaymentRequest(line) {
        if (line.payment_method_id?.use_payment_terminal !== 'mada_rpidriver') {
            return super.sendPaymentRequest(line);
        }

        this.pos.paymentTerminalInProgress = true;

        // Prevent the number buffer from being modified while terminal is active
        this.numberBuffer.capture();

        // Disable reversal on all lines once a terminal transaction has started
        this.paymentLines.forEach((pl) => { pl.can_be_reversed = false; });

        let success = false;
        try {
            success = await line.pay();
        } catch {
            line.set_payment_status('retry');
        }

        this.pos.paymentTerminalInProgress = false;

        if (
            success &&
            this.currentOrder.is_paid() &&
            this.pos.config.auto_validate_terminal_payment
        ) {
            this.validateOrder(false);
        }

        return success;
    },

    // ── Delete payment line ───────────────────────────────────────────────────

    deletePaymentLine(uuid) {
        const line = this.paymentLines.find((l) => l.uuid === uuid);

        if (line?.payment_method_id?.use_payment_terminal !== 'mada_rpidriver') {
            return super.deletePaymentLine(uuid);
        }

        const status = line.get_payment_status();

        if (
            ['waiting', 'waitingCard', 'timeout'].includes(status) &&
            line.payment_method_id.payment_terminal
        ) {
            // Mark as cancelling so UI shows feedback immediately
            line.set_payment_status('waitingCancel');

            // Ask RPiDriver to cancel, then remove the line
            line.payment_method_id.payment_terminal
                .send_payment_cancel(this.currentOrder, uuid)
                .then(() => {
                    this.currentOrder.remove_paymentline(line);
                    this.numberBuffer.reset();
                });
        } else if (status !== 'waitingCancel') {
            // Not in progress — remove directly
            this.currentOrder.remove_paymentline(line);
            this.numberBuffer.reset();
        }
    },

    // ── Manual payment fallback ───────────────────────────────────────────────

    async handleManualMadaPayment(uuid) {
        const line = this.paymentLines.find((l) => l.uuid === uuid);
        if (!line) return;

        const terminal = line.payment_method_id?.payment_terminal;
        if (terminal?.manualPayment) {
            await terminal.manualPayment(uuid);
        }
    },
});
