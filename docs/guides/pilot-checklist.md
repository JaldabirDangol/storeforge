# Pilot checklist

For roadmap task 36: one real shop runs a week of real orders. The pilot passes the Phase 3 gate only together with a fresh install in under an hour and a restore drill ([roadmap](../roadmap/roadmap.md)). Nothing here is done yet.

## Before the first day

- [ ] The shop knows the limits: refunds are sent by hand and only recorded in the software.
- [ ] Someone other than the developer installed the store on a new VPS from [self-hosting.md](../deployment/self-hosting.md). Time taken: ______
- [ ] Real domain, valid HTTPS on both hosts, database port not reachable from outside.
- [ ] The contact email is set in Settings, so new-order alerts arrive.
- [ ] Order emails reach Gmail and one other provider, and are not in spam (SPF and DKIM set).
- [ ] The owner set up the shop using only the [store owner guide](store-owner-guide.md). Note every place they had to ask for help.
- [ ] Off-site backup configured, run once, scheduled in cron.
- [ ] That backup restored on a second machine; row counts and a product image checked.
- [ ] Test orders on a phone: one cash on delivery, one bank transfer, both taken to delivered; one cancelled.
- [ ] Agreed who the owner calls when something breaks, and who checks **Orders** how often.

## Every day of the week

- [ ] Every new order was seen within the agreed time.
- [ ] Every order email that should have gone out arrived.
- [ ] Stock in **Stock** matches the shelf for the items sold.
- [ ] Last night's backup is in the log.
- [ ] `docker compose ps` shows all services healthy; `docker compose logs api worker` has no repeating errors; disk has free space.

## Log

| Date | What happened | Severity (blocks selling / annoying / idea) | Fixed in |
| --- | --- | --- | --- |
| | | | |

## End of the week

- [ ] A week of real orders completed.
- [ ] No open problem that blocks selling.
- [ ] Cash and bank totals match the dashboard.
- [ ] A final restore of the pilot data succeeds.
