/** @odoo-module */

import { PaymentMada } from "./payment_mada";

/**
 * Odoo 19.0 — import path changed from:
 *   @point_of_sale/app/store/pos_store      (16/17/18)
 * to:
 *   @point_of_sale/app/services/pos_store   (19.0)
 */
import { register_payment_method } from "@point_of_sale/app/services/pos_store";

/**
 * Register PaymentMada as the handler for 'mada_rpidriver' payment terminal.
 *
 * The key 'mada_rpidriver' must match the value returned by
 * PosPaymentMethod._get_payment_terminal_selection() in the Python model.
 *
 * Compatible with Odoo 19.0.
 */
register_payment_method("mada_rpidriver", PaymentMada);
