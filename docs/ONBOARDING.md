# Onboarding

## Customer

1. Open `/store`, add items to the cart and pick a delivery zone (Bengaluru pilot zones).
2. Enter name, phone, optional email and delivery instructions; choose **Cash on delivery** (online payment appears only when configured).
3. Place the order — the API re-prices the cart, checks stock, assigns the least-loaded courier and returns an ETA with a risk level.
4. The confirmation shows the order code (`ZPY-…`) and a **delivery pass** (QR). Keep it: it is the proof required at handoff.
5. Track at `/track` with the order code. Signed-in customers see history under `/track` and `/account`.
6. At the doorstep, show the QR. The courier scans it; the order closes exactly once and the receipt becomes available.

Creating an account is optional for ordering and required for saved addresses, history and in-app notifications.

## Courier

1. Sign in at `/login` with the account created by an administrator (**Admin → Users**, role `COURIER`, linked to a courier profile via **Admin → Couriers → Linked account**).
2. `/courier` opens the mobile-first workspace: assigned deliveries, pickup/drop addresses, instructions, predicted ETA.
3. **Accept** or **reject** an assignment. Rejections return the order to dispatch.
4. **Confirm pickup**, then **Start delivery**. Share location when prompted — permission is requested explicitly; demo pings are labelled *simulated*.
5. **Scan customer QR** at handoff. A successful scan completes the order and records the verification time and your identity. A replay or tampered pass is rejected.
6. Report exceptions (customer unreachable, address not found, weather hold, vehicle breakdown) from the delivery card.
7. `/courier` shows your delivery history and performance (completed, on-time rate, average time).

Rules: never ask for a numeric OTP — Zippy uses the signed pass only. Do not mark a delivery complete without scanning.

## Administrator

1. Provision the first administrator:
   ```bash
   python -m app.cli provision-admin --email ops@company.com --name "Ops Lead"
   ```
   Copy the printed password and rotate it after signing in (`/account` → change password).
2. **Admin → Users**: create dispatchers, operations managers, couriers and customers; assign roles; disable accounts when staff leave.
3. **Admin → Couriers**: maintain the fleet — name, phone, vehicle type/condition, availability. Link each courier to their login account so they can accept work.
4. **Admin → Catalog**: prices are authoritative; deactivate items instead of deleting them so historical orders keep their contents.
5. **Admin → Zones**: name, city type, coordinates, hub, SLA minutes and delivery fee. Coordinates feed the ML distance feature.
6. **Admin → Settings**: tax rate, base delivery fee, free-delivery threshold, SLA buffer. Changes apply to new orders.
7. **Admin → System**: confirm integration status before promising online payments or notifications to customers.
8. **Admin → Audit**: review privileged actions (role changes, settings, model activation) by actor, IP and request id.

Operational rhythm: check **Ops → Overview** at shift start, watch the dispatch board through peak hours, review **Analytics** weekly, retrain when enough completed deliveries exist.

## Dispatcher

- **Ops → Overview** for network state, then **Dispatch** for the board.
- Search by order code/customer, filter by status and zone, open an order for lifecycle history, reassign couriers and log exceptions.
- **Track** shows the customer-facing view; use it when a customer calls with their order code.
- **Analytics** exposes zone/courier performance, delay distribution and model monitoring — quote these figures, not intuition.

## Support scripts

| Situation | Response |
| --- | --- |
| "Where is my order?" | Ask for the order code, open `/track/<code>` |
| "My QR does not scan" | Check expiry; reissue from the order (`/qr/rotate`) and resend the pass |
| "Courier says delivered, I have nothing" | Open the order timeline; the verifying courier and timestamp are recorded; escalate with that evidence |
| "I was charged but the order is unpaid" | Check the payment webhook log and provider dashboard; never mark paid manually |
| "Change my phone number" | Customer updates it in `/account`; staff can correct via Admin → Users |
