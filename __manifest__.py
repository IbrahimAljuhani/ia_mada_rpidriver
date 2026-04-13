# -*- coding: utf-8 -*-
{
    'name'    : 'Mada Terminal — RPiDriver (NeoLeap)',
    'version' : '19.0.1.0.0',
    'category': 'Point of Sale',
    'summary' : 'Mada payment terminal (NeoLeap) for Odoo POS via RPiDriver — no IoT Box required',
    'author'  : 'Ibrahim Aljuhani',
    'email'   : 'info@ia.sa',
    'website' : 'https://ia.sa',
    'license' : 'LGPL-3',

    'description': """
Mada Terminal — RPiDriver (Odoo 19.0)
======================================
Integrates NeoLeap Mada payment terminals directly into Odoo POS using
RPiDriver, a lightweight Flask-based hardware proxy running on Raspberry Pi.

No Odoo IoT Box. No Enterprise licence. No pos_iot module.

Architecture
────────────
  Odoo POS (browser)
      └─► POST /hw_proxy/payment_terminal_transaction_start
               RPiDriver  ·  Flask  ·  Raspberry Pi
                   └─► WebSocket  ws://NeoLeap-IP:7000
                              NeoLeap Terminal (Mada)

Key Features
────────────
  ✓ Full NeoLeap WebSocket protocol  (CHECK_STATUS → SALE → TERMINAL_RESPONSE)
  ✓ 8-digit Terminal ID in every SALE command  (required by acquiring bank)
  ✓ All NeoLeap StatusCodes handled  (00, 01, 05, 11, 51, 54, 55 …)
  ✓ Polling-based — no long-lived browser connections
  ✓ Manual approval-code fallback  (network-loss recovery)
  ✓ Bilingual UI: Arabic for Arabic users, English otherwise
  ✓ Compatible with Odoo 19.0  (Community & Enterprise)
  ✓ One-click Test Connection button in payment method settings

Odoo 19.0 — API Changes vs 16/17/18
────────────────────────────────────
  • PaymentInterface import: @point_of_sale/app/utils/payment/payment_interface
  • register_payment_method import: @point_of_sale/app/services/pos_store
  • Method names: sendPaymentRequest / sendPaymentCancel  (camelCase)
  • Property: this.payment_method_id  (was: this.payment_method)
  • Base sendPaymentRequest & deletePaymentLine already handle terminal logic

Requirements
────────────
  Raspberry Pi running RPiDriver:
    pip install websocket-client

  /etc/rpidriver/config.ini:
    [neoleap_driver]
    neoleap_ip  = 192.168.1.100
    terminal_id = 12345678

  Odoo POS configuration:
    Settings → Hardware Proxy → set Raspberry Pi IP address
    """,

    # ── Dependencies ──────────────────────────────────────────────────────────
    # Only point_of_sale — no iot, no pos_iot, no Enterprise modules required.
    'depends': ['point_of_sale'],

    # ── Data ─────────────────────────────────────────────────────────────────
    'data': [
        'views/pos_payment_method_views.xml',
    ],

    # ── POS JavaScript assets ─────────────────────────────────────────────────
    'assets': {
        'point_of_sale._assets_pos': [
            'ia_mada_rpidriver/static/src/app/payment_mada.js',
            'ia_mada_rpidriver/static/src/app/payment_screen.js',
            'ia_mada_rpidriver/static/src/app/model.js',
        ],
    },

    'installable'  : True,
    'auto_install' : False,
    'application'  : False,
}
