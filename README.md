# ia_mada_rpidriver

**Mada Terminal — RPiDriver (NeoLeap)**

Odoo POS module that integrates NeoLeap Mada payment terminals using
[RPiDriver](https://github.com/ibrahimaljuhani/rpidriver) as the hardware proxy.

> **No Odoo IoT Box. No Enterprise licence. No `pos_iot` module.**

---

## How It Works

```
┌─────────────────────────────────────┐
│        Odoo POS  (browser)          │
│  payment_mada.js                    │
│  • Validates TID + IP               │
│  • POST → transaction_start         │
│  • Polls  → transaction_status      │
└──────────────┬──────────────────────┘
               │  JSON-RPC over HTTPS
               ▼
┌─────────────────────────────────────┐
│  RPiDriver  (Raspberry Pi · Flask)  │
│  neoleap_driver.py                  │
│  • CHECK_STATUS                     │
│  • SALE  { Amount, TerminalID }     │
│  • TERMINAL_RESPONSE → state        │
└──────────────┬──────────────────────┘
               │  WebSocket  ws://IP:7000
               ▼
┌─────────────────────────────────────┐
│     NeoLeap Terminal  (Mada)        │
│     Terminal ID: 12345678           │
└─────────────────────────────────────┘
```

---

## Requirements

### Odoo Server
| Requirement | Version |
|---|---|
| Odoo | 16.0 / 17.0 / 18.0 |
| Edition | Community **or** Enterprise |
| Depends | `point_of_sale` only |

### Raspberry Pi (RPiDriver)
```bash
pip install websocket-client
```

`/etc/rpidriver/config.ini`:
```ini
[rpidriver]
drivers = escpos_driver, neoleap_driver   # add neoleap_driver

[neoleap_driver]
neoleap_ip  = 192.168.1.100   # IP of the NeoLeap terminal
terminal_id = 12345678         # 8-digit TID from your bank
port        = 7000             # WebSocket port (do not change)
timeout     = 90               # seconds
```

---

## Installation

### 1 — Install RPiDriver on Raspberry Pi
```bash
# On Raspberry Pi
sudo bash /path/to/scripts/install_pi.sh
pip install websocket-client
```

Edit `/etc/rpidriver/config.ini` and add `neoleap_driver` to the drivers list.

### 2 — Install Odoo Module
Copy `ia_mada_rpidriver/` into your Odoo addons directory:
```
/opt/odoo/addons/ia_mada_rpidriver/
```

Then from the Odoo shell or UI:
```bash
./odoo-bin -u ia_mada_rpidriver -d your_database
```

Or via **Settings → Apps → Update Apps List** → Install **"Mada Terminal — RPiDriver"**.

### 3 — Configure POS Hardware Proxy
```
Odoo → Point of Sale → Configuration → Settings
  Hardware Proxy Address: https://192.168.1.xx:8069
```
*(Replace with your Raspberry Pi IP address)*

### 4 — Create Payment Method
```
Odoo → Point of Sale → Configuration → Payment Methods → New
  Name                : Mada
  Use Payment Terminal: Mada Terminal — RPiDriver (NeoLeap)
  NeoLeap IP Address  : 192.168.1.100
  Terminal ID (TID)   : 12345678   ← 8-digit code from your bank
```

Click **Test Connection** to verify the terminal is reachable.

### 5 — Add to POS Session
```
Odoo → Point of Sale → Configuration → Point of Sale
  Payment Methods: add "Mada"
```

---

## NeoLeap Protocol

The driver implements the full NeoLeap WebSocket protocol:

| Step | Direction | Command / Event | Description |
|---|---|---|---|
| 1 | Driver → Terminal | `CHECK_STATUS` | Ask if terminal is ready |
| 2 | Terminal → Driver | `TERMINAL_STATUS` `READY` | Terminal confirms ready |
| 3 | Driver → Terminal | `SALE` | Send amount + TID |
| 4 | Terminal → Driver | `TERMINAL_RESPONSE` | Final result |

### SALE Command Fields
```json
{
  "Command"       : "SALE",
  "Amount"        : "12.50",
  "TerminalID"    : "12345678",
  "AdditionalData": "POS-00042"
}
```

### StatusCode Reference
| Code | Meaning | POS Action |
|---|---|---|
| `00` | Approved ✅ | Payment done |
| `01` | Declined by bank | Retry / other card |
| `05` | Do not honour | Contact bank |
| `11` | Cancelled | Retry |
| `51` | Insufficient funds | Other card |
| `54` | Expired card | Other card |
| `55` | Incorrect PIN | Retry |
| `91` | Issuer unavailable | Retry later |

---

## Payment Flow (POS UI)

```
Cashier clicks PAY
    │
    ├─ Validates IP + TID format
    │
    ├─ POST /hw_proxy/payment_terminal_transaction_start
    │     ↳ RPiDriver starts WebSocket in background
    │
    ├─ Status: waitingCard  (customer taps/inserts card)
    │
    ├─ Poll every 2s → /hw_proxy/payment_terminal_transaction_status
    │     ↳ waiting  → keep polling
    │     ↳ accepted → payment done ✅
    │     ↳ declined → show error, retry
    │     ↳ cancelled → silent retry
    │
    └─ Timeout (95s) → cancel + show message
```

### Manual Fallback
If the terminal approved the payment but the network was lost:
1. Cashier clicks **Manual Payment** button
2. Reads approval code from the terminal receipt
3. Enters the 6+ digit code
4. Order is marked as paid (`force_done`)

---

## Troubleshooting

| Problem | Likely Cause | Solution |
|---|---|---|
| "Could not reach RPiDriver" | RPiDriver not running | `sudo systemctl start rpidriver` |
| "Terminal not ready (BUSY)" | Previous transaction pending | Wait 30s, or restart NeoLeap app |
| "Timed out (95s)" | Network issue between Pi and terminal | Check Wi-Fi / cable |
| "Declined by bank (01)" | Card issue | Use another card |
| Connection test fails | Wrong IP or NeoLeap app not open | Verify IP, open NeoLeap app |
| SSL certificate error | Self-signed cert not trusted | Add cert exception in browser |

### Check RPiDriver Logs
```bash
sudo journalctl -u rpidriver -f
```

### Check NeoLeap Driver Status
```bash
curl -sk https://192.168.1.xx:8069/hw_proxy/status_json \
  -d '{"jsonrpc":"2.0","method":"call","params":{}}' | python3 -m json.tool
```

---

## Migration from ia_mada_iot

If you previously used `ia_mada_iot`:

1. Uninstall `ia_mada_iot`
2. Install `ia_mada_rpidriver`
3. Reconfigure payment methods:
   - Change terminal type from `mada_iot` → `Mada Terminal — RPiDriver`
   - Add Terminal ID (was not required in the old module)
4. Remove IoT Box configuration from POS settings (no longer needed)

---

## Security Notes

- RPiDriver runs on **HTTPS** with a self-signed certificate (generated by `install_pi.sh`)
- The browser will warn about the self-signed cert on first access — add an exception
- CORS is configured to allow POS browser requests to `/hw_proxy/*`
- Terminal ID and IP are stored in Odoo database (not in JS/browser)

---

## Author

**Ibrahim Aljuhani**
- Email: info@ia.sa
- Website: https://ia.sa
- License: LGPL-3
