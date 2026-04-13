# -*- coding: utf-8 -*-
import socket
from odoo import fields, models, api, _
from odoo.exceptions import UserError


class PosPaymentMethod(models.Model):
    _inherit = 'pos.payment.method'

    # ── NeoLeap / RPiDriver fields ────────────────────────────────────────────

    neoleap_ip = fields.Char(
        string='NeoLeap IP Address',
        help=(
            'IP address of the NeoLeap Mada terminal on the local network.\n'
            'Example: 192.168.1.100\n'
            'The terminal must be reachable from the Raspberry Pi running RPiDriver.'
        ),
    )

    terminal_id = fields.Char(
        string='Terminal ID (TID)',
        size=8,
        help=(
            '8-digit Terminal ID assigned by the acquiring bank (e.g. Al Rajhi, SNB).\n'
            'Printed on the terminal configuration receipt or provided by your bank.\n'
            'Example: 12345678\n'
            'Sent in every SALE command — required for bank reconciliation.'
        ),
    )

    # ── Payment terminal registration ─────────────────────────────────────────

    def _get_payment_terminal_selection(self):
        return super()._get_payment_terminal_selection() + [
            ('mada_rpidriver', 'Mada Terminal — RPiDriver (NeoLeap)'),
        ]

    # ── POS data loading ──────────────────────────────────────────────────────

    @api.model
    def _load_pos_data_fields(self, config):
        """Send neoleap_ip and terminal_id to the POS browser session.

        Odoo 19.0 passes the config object (not config_id integer).
        The parent signature is _load_pos_data_fields(self, config).
        """
        params = super()._load_pos_data_fields(config)
        params += ['neoleap_ip', 'terminal_id']
        return params

    # ── Validation ────────────────────────────────────────────────────────────

    def _validate_neoleap_config(self):
        """
        Validate that neoleap_ip and terminal_id are properly configured.
        Raises UserError with a clear message if anything is missing or invalid.
        """
        self.ensure_one()

        if not self.neoleap_ip:
            raise UserError(_('Please enter the NeoLeap IP address.'))

        tid = (self.terminal_id or '').strip()
        if not tid:
            raise UserError(_('Please enter the Terminal ID (TID).'))
        if not tid.isdigit() or len(tid) != 8:
            raise UserError(_(
                'Terminal ID must be exactly 8 digits (e.g. 12345678).\n'
                'You entered: %s'
            ) % tid)

        return self.neoleap_ip.strip(), tid

    # ── Actions ───────────────────────────────────────────────────────────────

    def action_test_neoleap_connection(self):
        """
        Test TCP connectivity to the NeoLeap terminal on port 7000.

        A successful connection means the terminal is reachable on the network.
        The NeoLeap app must also be running on the terminal for payments to work.
        """
        self.ensure_one()

        if self.use_payment_terminal != 'mada_rpidriver':
            raise UserError(_(
                'This action is only available for Mada Terminal — RPiDriver.'
            ))

        # Validate Terminal ID format before testing connection
        tid = (self.terminal_id or '').strip()
        if tid and (not tid.isdigit() or len(tid) != 8):
            return {
                'type': 'ir.actions.client',
                'tag' : 'display_notification',
                'params': {
                    'title'  : _('Invalid Terminal ID ⚠️'),
                    'message': _('Terminal ID must be exactly 8 digits (e.g. 12345678).'),
                    'type'   : 'warning',
                    'sticky' : False,
                },
            }

        if not self.neoleap_ip:
            raise UserError(_('Please enter the NeoLeap IP address first.'))

        ip   = self.neoleap_ip.strip()
        port = 7000

        try:
            sock = socket.create_connection((ip, port), timeout=5)
            sock.close()
            tid_label = (_(' — TID: %s') % tid) if tid else ''
            return {
                'type': 'ir.actions.client',
                'tag' : 'display_notification',
                'params': {
                    'title'  : _('Connection Successful ✅'),
                    'message': _(
                        'Connected to NeoLeap at %s:%s%s\n'
                        'Verify that the NeoLeap app is open and ready on the terminal.'
                    ) % (ip, port, tid_label),
                    'type'   : 'success',
                    'sticky' : False,
                },
            }
        except (socket.timeout, ConnectionRefusedError, OSError) as exc:
            return {
                'type': 'ir.actions.client',
                'tag' : 'display_notification',
                'params': {
                    'title'  : _('Connection Failed ❌'),
                    'message': _(
                        'Could not reach NeoLeap at %s:%s\n'
                        'Error: %s\n\n'
                        'Check that:\n'
                        '• The terminal is powered on\n'
                        '• The NeoLeap app is running\n'
                        '• The IP address is correct\n'
                        '• Both devices are on the same network'
                    ) % (ip, port, str(exc)),
                    'type'   : 'danger',
                    'sticky' : True,
                },
            }
