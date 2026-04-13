# Changelog — ia_mada_rpidriver

All notable changes to this module are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [1.0.0] — 2026-04-13

### 🎉 Initial Release

Complete rewrite of `ia_mada_iot` — now targeting RPiDriver instead of
the Odoo IoT Box. All features from the previous module are preserved,
with significant improvements in architecture, reliability, and compatibility.

---

### Added

#### Odoo Module
- `terminal_id` field on `pos.payment.method` — stores the 8-digit Terminal ID
  required by the acquiring bank for every SALE command and reconciliation
- `_validate_neoleap_config()` — server-side validation of IP and TID before
  showing the Test Connection button
- Improved `action_test_neoleap_connection()`:
  - Validates Terminal ID format (must be exactly 8 digits) before TCP test
  - Shows TID in the success notification for confirmation
  - Lists actionable troubleshooting steps in failure notification
- `payment_screen.js`: `handleManualMadaPayment()` — entry point for manual
  approval code fallback from the payment screen UI

#### JavaScript
- `payment_mada.js`: individual validation messages for missing IP, missing TID,
  and malformed TID (regex `/^\d{8}$/`) before contacting RPiDriver
- `_pollStatus()`: structured `switch` on `status.status` for clearer state handling
- Specific bank-decline message for StatusCode `01` vs generic error for others
- Timeout sends explicit cancel to RPiDriver before showing the timeout message
- `_madaCancel()`: silent failure on cancel (does not block cashier UI)

---

### Changed

#### Architecture — RPiDriver replaces Odoo IoT Box
| Before (`ia_mada_iot`) | After (`ia_mada_rpidriver`) |
|---|---|
| Requires `iot` + `pos_iot` modules | Requires `point_of_sale` only |
| Enterprise licence needed | Community & Enterprise |
| IoT Box image on Raspberry Pi | RPiDriver (Flask) on Raspberry Pi |
| `device.action()` WebSocket protocol | `fetch()` hw_proxy JSON-RPC |
| Long-lived IoT connection | Stateless polling every 2 seconds |
| No Terminal ID support | Terminal ID in every SALE command |

#### Payment terminal key
- Changed from `mada_iot` → `mada_rpidriver`
  *(breaking — requires reconfiguration of payment methods)*

#### Module structure — simplified
- Removed `iot_handlers/` directory (no longer needed)
- Removed `controllers/` directory (no longer needed)
- `__init__.py` now only imports `models` (clean, no dead imports)

#### `_(f'...')` bug fixed
- `pos_payment_method.py`: replaced `_(f' — TID: {tid}')` (f-string not
  extractable by Babel) with `(_(' — TID: %s') % tid)` (correct gettext pattern)

#### Odoo version compatibility
- Removed `18.0` version prefix from manifest — module is compatible with
  Odoo **16, 17, and 18** (Community & Enterprise)
- Verified: `PaymentInterface`, `AlertDialog`, `register_payment_method`,
  `patch()` — all available in 16/17/18 at the same import paths

---

### Removed
- `iot_handlers/mada_handler.py` — replaced by `rpidriver/plugins/neoleap_driver.py`
- `iot_handlers/__init__.py`
- `controllers/main.py` — IoT Box saas~19.1 compatibility fix (no longer needed)
- `controllers/__init__.py`
- Dependency on `iot` and `pos_iot` Odoo modules

---

### Migration from ia_mada_iot

`ia_mada_rpidriver` is a **new module** (different technical name).
Odoo will not automatically migrate data from `ia_mada_iot`.

**Manual steps required:**
1. Uninstall `ia_mada_iot`
2. Install `ia_mada_rpidriver`
3. Re-create payment methods:
   - Select terminal type: `Mada Terminal — RPiDriver (NeoLeap)`
   - Enter `neoleap_ip` (same as before)
   - Enter `terminal_id` — **new required field** (get from bank or terminal receipt)
4. Remove IoT Box address from POS settings (no longer used)
5. On Raspberry Pi: add `neoleap_driver` to RPiDriver's `drivers` config key

---

## [Unreleased]

### Planned
- Migration script to copy `neoleap_ip` from `ia_mada_iot` payment methods
- Support for NeoLeap `REFUND` command (return transactions)
- Receipt printing on the NeoLeap terminal after payment
- Configurable polling interval per payment method
- Dashboard card in RPiDriver web UI showing terminal status
