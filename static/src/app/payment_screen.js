/** @odoo-module */

import { PaymentScreen } from "@point_of_sale/app/screens/payment_screen/payment_screen";
import { patch } from "@web/core/utils/patch";

/**
 * PaymentScreen patch for mada_rpidriver — Odoo 19.0.
 *
 * Odoo 19.0 note
 * ──────────────
 * The base PaymentScreen in 19.0 already handles terminal logic that previously
 * required patching in 16/17/18:
 *
 *   • sendPaymentRequest — sets paymentTerminalInProgress, captures numberBuffer,
 *                          calls line.pay(), auto-validates on isPaid().
 *   • deletePaymentLine  — calls sendPaymentCancel + removePaymentline for any
 *                          terminal with status waiting/waitingCard/timeout.
 *
 * This patch therefore only adds the manual approval-code fallback entry point
 * (handleManualMadaPayment), which has no equivalent in the base screen.
 */
patch(PaymentScreen.prototype, {

    // ── Manual payment fallback ───────────────────────────────────────────────

    /**
     * Entry point for the manual approval-code fallback.
     *
     * Called from the POS UI when the cashier needs to manually enter the
     * bank approval code printed on the terminal receipt (used when the
     * connection to RPiDriver was lost before the status was received).
     *
     * @param {string} uuid  UUID of the payment line
     */
    async handleManualMadaPayment(uuid) {
        const line = this.paymentLines.find((l) => l.uuid === uuid);
        if (!line) return;

        const terminal = line.payment_method_id?.payment_terminal;
        if (terminal?.manualPayment) {
            await terminal.manualPayment(uuid);
        }
    },
});
