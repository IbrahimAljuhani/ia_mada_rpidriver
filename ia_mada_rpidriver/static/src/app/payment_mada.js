/** @odoo-module */

/**
 * Odoo 19.0 — import path changed from:
 *   @point_of_sale/app/payment/payment_interface          (16/17/18)
 * to:
 *   @point_of_sale/app/utils/payment/payment_interface    (19.0)
 */
import { PaymentInterface } from "@point_of_sale/app/utils/payment/payment_interface";
import { AlertDialog } from "@web/core/confirmation_dialog/confirmation_dialog";
import { TextInputPopup } from "@point_of_sale/app/components/popups/text_input_popup/text_input_popup";

/**
 * PaymentMada — RPiDriver edition (Odoo 19.0)
 * ─────────────────────────────────────────────
 * Handles Mada payment via RPiDriver (Raspberry Pi) → NeoLeap terminal.
 *
 * Odoo 19.0 API changes vs 16/17/18:
 *   • send_payment_request  → sendPaymentRequest   (camelCase)
 *   • send_payment_cancel   → sendPaymentCancel    (camelCase)
 *   • this.payment_method   → this.payment_method_id
 *
 * Communication flow:
 *   POS JS  ──POST──►  /hw_proxy/payment_terminal_transaction_start
 *                       RPiDriver opens WebSocket → NeoLeap
 *                       CHECK_STATUS → SALE (with TerminalID)
 *
 *   POS JS  ──POST──►  /hw_proxy/payment_terminal_transaction_status  (every 2s)
 *                       returns: waiting | accepted | cancelled | error
 *
 *   POS JS  ──POST──►  /hw_proxy/payment_terminal_transaction_cancel
 *                       (on line delete or timeout)
 *
 * Compatible: Odoo 19.0 — Community & Enterprise.
 * Requires  : RPiDriver running on Raspberry Pi with neoleap_driver loaded.
 */
export class PaymentMada extends PaymentInterface {

    setup(pos, payment_method_id) {
        super.setup(...arguments);
        this.dialog = this.env.services.dialog;
    }

    // ── PaymentInterface overrides (19.0 camelCase API) ───────────────────────

    /**
     * Called by Odoo 19.0 when the cashier clicks "Send" on a payment line.
     * Method name in 19.0: sendPaymentRequest  (was: send_payment_request)
     */
    sendPaymentRequest(uuid) {
        super.sendPaymentRequest(uuid);
        return this._madaPay(uuid);
    }

    /**
     * Called by Odoo 19.0 when a payment line is cancelled/deleted.
     * Method name in 19.0: sendPaymentCancel  (was: send_payment_cancel)
     */
    sendPaymentCancel(order, uuid) {
        super.sendPaymentCancel(order, uuid);
        return this._madaCancel();
    }

    close() {}

    // ── Bilingual helper ──────────────────────────────────────────────────────

    /**
     * Returns Arabic text for Arabic-locale users, English for everyone else.
     * @param {string} ar  Arabic string
     * @param {string} en  English string
     */
    _t(ar, en) {
        const lang = this.env.services.user?.lang || "en_US";
        return lang.startsWith("ar") ? ar : en;
    }

    _title() {
        return this._t("جهاز مدى", "Mada Terminal");
    }

    // ── RPiDriver communication ───────────────────────────────────────────────

    /**
     * Returns the RPiDriver base URL.
     *
     * Uses the POS Hardware Proxy address configured in POS settings.
     * Falls back to HTTPS localhost:8069 if not set.
     */
    _getRpiUrl() {
        const proxy = (this.pos.config.proxy_address || "").trim();
        if (proxy) {
            return proxy.startsWith("http") ? proxy : `https://${proxy}`;
        }
        return "https://localhost:8069";
    }

    /**
     * Call an hw_proxy endpoint on RPiDriver via JSON-RPC 2.0.
     * @param {string} endpoint  Endpoint name (without /hw_proxy/ prefix)
     * @param {object} params    JSON-RPC params object
     * @returns {Promise<object>} Resolved result from RPiDriver
     * @throws {Error} On HTTP error or JSON-RPC error response
     */
    async _rpiCall(endpoint, params = {}) {
        const url = `${this._getRpiUrl()}/hw_proxy/${endpoint}`;
        const response = await fetch(url, {
            method : "POST",
            headers: { "Content-Type": "application/json" },
            body   : JSON.stringify({
                jsonrpc: "2.0",
                method : "call",
                id     : Date.now(),
                params,
            }),
        });
        if (!response.ok) {
            throw new Error(`RPiDriver HTTP ${response.status}: ${response.statusText}`);
        }
        const json = await response.json();
        if (json.error) {
            throw new Error(json.error.message || "RPiDriver returned an error");
        }
        return json.result;
    }

    // ── Payment flow ──────────────────────────────────────────────────────────

    async _madaPay(uuid) {
        const order = this.pos.get_order();
        const line  = order.payment_ids.find((l) => l.uuid === uuid);
        if (!line) return false;

        /**
         * In Odoo 19.0, the payment method object is accessed via:
         *   this.payment_method_id  (was: this.payment_method in 16/17/18)
         */
        const pm         = this.payment_method_id;
        const neoleapIp  = (pm.neoleap_ip  || "").trim();
        const terminalId = (pm.terminal_id || "").trim();

        // ── Validate configuration before contacting RPiDriver ─────────────
        if (!neoleapIp) {
            this._showError(
                this._t(
                    "يرجى ضبط عنوان IP الخاص بجهاز NeoLeap في إعدادات طريقة الدفع.",
                    "Please configure the NeoLeap IP address in the payment method settings."
                )
            );
            line.setPaymentStatus("retry");
            return false;
        }

        if (!terminalId) {
            this._showError(
                this._t(
                    "يرجى ضبط رقم Terminal ID (8 أرقام) في إعدادات طريقة الدفع.",
                    "Please configure the Terminal ID (8 digits) in the payment method settings."
                )
            );
            line.setPaymentStatus("retry");
            return false;
        }

        if (!/^\d{8}$/.test(terminalId)) {
            this._showError(
                this._t(
                    `رقم Terminal ID غير صحيح: "${terminalId}". يجب أن يكون 8 أرقام بالضبط.`,
                    `Invalid Terminal ID: "${terminalId}". Must be exactly 8 digits.`
                )
            );
            line.setPaymentStatus("retry");
            return false;
        }

        const amount  = line.amount.toFixed(2);
        const orderId = order.uid || order.name || "";

        line.setPaymentStatus("waitingCard");

        // ── Start transaction on RPiDriver ─────────────────────────────────
        let startResult;
        try {
            startResult = await this._rpiCall("payment_terminal_transaction_start", {
                amount     : amount,
                neoleap_ip : neoleapIp,
                terminal_id: terminalId,
                order_id   : orderId,
            });
        } catch (err) {
            this._showError(
                this._t(
                    `تعذّر الاتصال بـ RPiDriver.\nتأكد من تشغيل RPiDriver على Raspberry Pi.\n\nالخطأ: ${err.message}`,
                    `Could not reach RPiDriver.\nMake sure RPiDriver is running on the Raspberry Pi.\n\nError: ${err.message}`
                )
            );
            line.setPaymentStatus("retry");
            return false;
        }

        if (startResult?.status === "error") {
            this._showError(
                startResult.message ||
                this._t("فشل بدء عملية الدفع.", "Failed to start the transaction.")
            );
            line.setPaymentStatus("retry");
            return false;
        }

        // ── Poll for final status ──────────────────────────────────────────
        return await this._pollStatus(line);
    }

    /**
     * Poll /hw_proxy/payment_terminal_transaction_status every 2 seconds
     * until a final state is reached or the 95-second timeout expires.
     *
     * @param {object} line      POS payment line
     * @param {number} pollMs    Polling interval in ms   (default: 2 000)
     * @param {number} timeoutMs Total timeout in ms      (default: 95 000)
     */
    async _pollStatus(line, pollMs = 2_000, timeoutMs = 95_000) {
        const deadline = Date.now() + timeoutMs;

        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, pollMs));

            let status;
            try {
                status = await this._rpiCall("payment_terminal_transaction_status");
            } catch {
                // Transient network error — keep polling until deadline
                continue;
            }

            switch (status?.status) {

                case "accepted":
                    // transaction_id → ECRReferenceNumber (receipt + bank reconciliation)
                    if (status.transactionId) line.transaction_id = status.transactionId;
                    // card_type field shows brand + auth code
                    if (status.cardType && status.authCode) {
                        line.card_type = `${status.cardType} — ${status.authCode}`;
                    } else if (status.cardType) {
                        line.card_type = status.cardType;
                    } else if (status.authCode) {
                        line.card_type = status.authCode;
                    }
                    line.setPaymentStatus("done");
                    return true;

                case "cancelled":
                    line.setPaymentStatus("retry");
                    return false;

                case "error": {
                    // Bank decline gets a specific, actionable message
                    const msg = status.statusCode === "01"
                        ? this._t(
                            "رفضت البنك البطاقة. يرجى استخدام بطاقة أخرى أو التواصل مع البنك.",
                            "Transaction declined by bank. Please use another card or contact the bank."
                          )
                        : status.message ||
                          this._t("فشلت عملية الدفع. يرجى المحاولة مرة أخرى.", "Payment failed. Please try again.");
                    this._showError(msg);
                    line.setPaymentStatus("retry");
                    return false;
                }

                // "waiting" | "idle" → keep polling
            }
        }

        // ── Timeout ────────────────────────────────────────────────────────
        await this._rpiCall("payment_terminal_transaction_cancel").catch(() => {});
        this._showError(
            this._t(
                "انتهت مهلة الاتصال بجهاز مدى (95 ثانية).\nيرجى التحقق من الجهاز والمحاولة مرة أخرى.",
                "Mada terminal timed out (95 seconds).\nPlease check the terminal and try again."
            )
        );
        line.setPaymentStatus("retry");
        return false;
    }

    async _madaCancel() {
        try {
            await this._rpiCall("payment_terminal_transaction_cancel");
        } catch {
            // Cancel failure must not block the cashier UI
        }
        return true;
    }

    // ── Manual approval code fallback ─────────────────────────────────────────

    /**
     * Show a text input asking the cashier to enter the bank approval code manually.
     *
     * Used when the terminal processed the payment and printed a receipt,
     * but the connection to RPiDriver was lost before the status was received.
     * The cashier reads the approval code from the terminal receipt.
     */
    async manualPayment(uuid) {
        const order = this.pos.get_order();
        const line  = order.payment_ids.find((l) => l.uuid === uuid);
        if (!line) return;

        const { confirmed, inputValue } = await new Promise((resolve) => {
            this.dialog.add(TextInputPopup, {
                title      : this._t("أدخل رقم الموافقة", "Enter Approval Code"),
                placeholder: this._t("6 أرقام على الأقل", "Minimum 6 digits"),
                getPayload : (val) => resolve({ confirmed: true,  inputValue: val }),
                close      : ()   => resolve({ confirmed: false, inputValue: "" }),
            });
        });

        if (!confirmed) return;

        const code = (inputValue || "").trim();
        if (code.length < 6) {
            this._showError(
                this._t(
                    "يجب أن يكون رقم الموافقة 6 أرقام على الأقل.",
                    "Approval code must be at least 6 digits."
                )
            );
            return;
        }

        line.transaction_id = code;
        line.setPaymentStatus("force_done");
    }

    // ── UI ────────────────────────────────────────────────────────────────────

    _showError(msg) {
        this.dialog.add(AlertDialog, {
            title: this._title(),
            body : msg,
        });
    }
}
