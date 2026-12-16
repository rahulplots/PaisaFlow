# PaisaFlow — Product Specification

**Tagline:** *"Know where your money goes. Know where your money should go."*  
**Currency:** INR (`₹`) • **Locale:** `en-IN` • **Default Timezone:** `Asia/Kolkata`  
**Primary Income Context:** Variable weekly gig-work earnings (e.g., BigBasket delivery partner), fully customizable by the user.

## 1. Core Objectives
PaisaFlow is a database-driven Personal Finance Operating System built to answer ten real-world questions accurately:
1. Actual money available in bank/cash accounts.
2. Safe-to-Spend liquidity after explicit active reservations.
3. Daily and weekly earnings logged.
4. Expected weekly salary/payouts (net of TDS and deductions).
5. Pending historical debt (Legacy Carry) & active liabilities.
6. Upcoming due payments and EMIs.
7. Category-wise spending breakdown.
8. Cash runway duration.
9. Savings progress toward goals and emergency buffers.
10. Actionable financial intelligence and alerts.

## 2. Application Modules & Routes
- `/dashboard` — Customizable financial command center
- `/transactions` — Posted cash ledger, search/filter, voiding, attachments
- `/accounts` — Bank/cash/wallet accounts and statement reconciliation
- `/earnings` — Daily order/incentive earnings log
- `/payouts` — Weekly salary periods, TDS rules, and payout reconciliation
- `/legacy-carry` — Historical debts, repayments, adjustments, and confirmed write-offs
- `/liabilities` — Active debts, Bike EMI, and active repayment commitments
- `/budgets` — Weekly/monthly/custom envelope budgets with threshold warnings
- `/savings` — Emergency fund and targeted savings goals
- `/forecast` — Cash-flow projections, burn rate, and shortage warnings
- `/calendar` — Financial calendar and user-controlled reminders
- `/reports` — 15 report types with preview and PDF/Excel/CSV export
- `/settings` — Appearance, financial defaults, categories, dashboard layout, automation

## 3. Non-Negotiable Product Principles
- Financial accuracy and auditability override visual decoration.
- Never hardcode personal financial balances or generate fake production transactions.
- Never store banking passwords, UPI PINs, OTPs, or card PINs.
- Keep expected payouts and historical legacy debt isolated from Actual Cash Balance.
