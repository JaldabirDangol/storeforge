# Store owner guide

How to set up your shop and run it day to day. You need the dashboard and shop addresses, and the one-time link from whoever installed the store ([install guide](../deployment/self-hosting.md)). The examples use `admin.example.com` for the dashboard and `shop.example.com` for the shop.

## Sign in

1. Open the one-time link and choose a password of at least 10 characters. The link works for 1 hour.
2. From then on, sign in at `https://admin.example.com/admin`.
3. If the link expired or you forget your password, click **Forgot password?** on the sign-in page and follow the email.

The menu has **Overview**, **Orders**, **Products**, **Stock**, **Customers**, **Discounts**, **Team** and **Settings**. On a computer you can press `/` to search for a page. Your account menu, with your name on it, switches between light and dark themes.

### A second step at sign-in (recommended for the owner)

Open your account menu and choose **Sign-in security**. Enter your password, scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, Aegis and others), and enter the code it shows. Save the ten recovery codes somewhere other than your phone: each one signs you in once. If you lose both, whoever runs your server can switch the second step off for you.

## Set up the shop

Do these in order. The shop can take a real order when all of them are done.

### 1. Business details

Open **Settings** and find **Business details** and **Store pages**.

| Field | What shoppers see |
| --- | --- |
| Store name | The name of your shop |
| Contact email, Contact phone | How to reach you, including in order emails. **New order alerts go to the contact email**, so fill it in. |
| Promo line | One line above the shop header; empty shows none |
| Returns page link | An `https` address, or a path on your shop |
| Link 1 name, Link 1 address | Social links, up to six (**Add a social link**) |

Click **Save store details**.

### 2. Logo, colour and font

Under **Branding**:

1. **Upload logo**: JPEG, PNG, WebP or AVIF, up to 10 MB. SVG is not accepted. The logo is saved at once. Without a logo the shop shows the first letter of its name.
2. **Brand colour**: type a code such as `#7a2e1f` or use the colour picker. The preview shows the light and dark shop. If your colour would make button text hard to read, it is darkened or lightened, and the preview says so.
3. **Heading font**: choose one, then click **Save colour and font**.

### 3. Payments

Shoppers can pay in two ways. No money goes through the software; you collect it yourself.

- **Cash on delivery** is on for a new shop. To switch it off, fill in bank transfer first, then untick **Settings → Cash on delivery → Accept cash on delivery** and click **Save store details**.
- **Bank transfer** is offered only when you fill in **Settings → Bank transfer → Instructions**. Write the bank name, account name, account number, and ask for the order number as the reference. Click **Save store details**. To stop offering it, clear the box and save.

### 4. Delivery areas and rates

Shoppers cannot check out to an address that no delivery zone covers.

1. In **Settings → Delivery**, click **Add a delivery zone**.
2. **Zone name**: for example `Kathmandu Valley`.
3. **Areas covered**: district or province names, one per line or separated by commas. The spelling must match what the shopper types as their district, or the province they choose. Capital letters do not matter.
4. Keep **Offer delivery to this zone** ticked.
5. Under **Rate 1**, enter a name (such as `Standard delivery`) and a price. **Add a rate** gives shoppers a second choice, such as express delivery.
6. Click **Save zone**.

The most specific zone wins: a zone that names the district is used first, then one that names the province, then a zone with **no areas listed**. That last kind covers everywhere else. If you deliver nationwide, create one zone with the areas left empty. If you only deliver locally, do not create one.

### 5. Categories

Categories help shoppers browse. Open **Products**, then **Categories**.

1. Click **Add category**.
2. Enter a **Name**. The **URL name** is the end of the category's web address.
3. Optionally choose a **Parent category** to make a subcategory.
4. Tick **Show this category in the store** and click **Add category**.

### 6. First products

1. Open **Products** and click **Add product**.
2. Enter the **Product name** and a **Description** (plain text).
3. If the product comes in sizes or colours, add them now under **Options**: an **Option name** (`Size`) and its **Values** separated by commas (`S, M, L`). **You cannot add options to a product after saving it.**
4. Enter the price. The **Compare-at price** is optional and shows as the old price. With options, each combination has its own **SKU** and price.
5. Tick its categories, then click **Save product**. It is saved as a draft that shoppers cannot see.
6. On the product page, under **Images**, click **Upload images** (up to 20, 10 MB each). The first is the main photo. Fill in each description for people who cannot see the photo. Image changes save at once.
7. Add stock (next section). **A new product has no stock and shows as Sold out until you do.**
8. Click **Publish**.

**Unpublish** hides a product and turns it back into a draft. **Archive** removes it from the shop and the product list.

### 7. Stock

Open **Stock** (or **See and adjust stock** on a product). For each item, click **Adjust** and choose **Add stock**, **Remove stock** or **Set the counted total**, enter the number, choose a **Reason**, add a note if useful, and save. **History** shows every change to an item. Orders reduce stock and cancelled orders return it, so you only record deliveries from suppliers, damage and counts.

### 8. Discount code (optional)

Open **Discounts** and click **Add code**. Enter the **Code** shoppers will type, choose **Percentage off** or **Fixed amount off**, and set the value. Optional: **Minimum order**, **Starts**, **Ends** and **Usage limit**. Keep **Shoppers can use this code** ticked. The discount applies to the items, not to delivery. Shoppers enter it at checkout.

### 9. Place a test order

Before telling anyone about the shop, open `https://shop.example.com` on your phone, add a product to the bag, check out with your own email and confirm that:

- the right delivery choices and prices appear;
- the confirmation email arrives;
- the order appears under **Orders** in the dashboard.

Then open the order and click **Cancel order**, so the stock returns.

## Handle orders

You get an email for each new order at the **Contact email** in your settings. Without one you get none, so open **Orders** several times a day either way. You can search, and filter by **Fulfilment**, **Status**, **Payment method**, **Payment** and date.

Open an order to see the items, the customer's name, phone, email and address, the payment and the history.

| Step | What you do | What the shopper gets |
| --- | --- | --- |
| New order | It shows as **Pending** | "Order received" email |
| Check it (call the customer if in doubt) | Click **Confirm order** | "Order confirmed" email |
| Hand it to the courier | Fill in **Courier** and **Tracking number** (both optional), click **Mark as shipped** | "On its way" email |
| Fix courier details | Change them, click **Save tracking** | "New delivery details" email |
| It arrives | Click **Mark as delivered** | "Delivered" email |

**Payment:**

- Cash on delivery: once you have the money from the courier, click **Mark cash collected**.
- Bank transfer: check your bank statement first. Enter the **Transfer reference** and click **Mark as paid**. It is sensible to confirm and ship only after this.

**Cancelling:** click **Cancel order** before it is delivered. The stock returns and the shopper is emailed. This cannot be undone. If the order was already paid, the page shows **Refund due**: send the money back yourself, then enter a reference if you have one and click **Mark refund as paid** (owner, admin and manager).

**Fake orders:** open one and click **Block this customer**. New orders from that phone number or email are refused. To block someone by hand, or to unblock, go to **Customers → Blocked from ordering**.

**Invoice:** click **Print invoice**, then **Print**. It is laid out for A4.

## Overview and customers

**Overview** shows the last 30 days: **Revenue**, **Orders**, **Average order** and **Cash still to collect**.

**Customers** lists who has ordered, with their contact details, orders and total spent. It is for looking up; you cannot edit customers there.

## Staff

Give each person their own sign-in; do not share your password.

| Role | Can do |
| --- | --- |
| Owner, Admin | Everything, including Team and Settings |
| Manager | Products, stock, orders, payments, cancellations, customers, discounts |
| Staff | See orders, confirm and ship them, adjust stock |

Only the Owner and Admins can open **Team**. There is one Owner: you.

**To add someone:**

1. Open **Team** and click **Invite**.
2. Enter their **Email**, choose a **Role** and click **Send invitation**. You can give your own role or a lower one.
3. They open the link in the email, click **Create an account** and use that same address.
4. They confirm the address from a second email, open the invitation link again, sign in and click **Accept invitation**.

The invitation waits under **Pending invitations** for 48 hours. **Resend** sends it again and **Cancel** stops the link working.

**To change or remove someone:** on their row click **Change role** or **Remove**. This works on people below your own role, so an Admin cannot change the Owner or another Admin. A removed person loses access from their next action.

## Not in this version

Online card or wallet payments, automatic refunds, a homepage editor.

Shoppers can keep a wishlist with the heart on a product. It is saved in their own browser, so it does not follow them to another device and you do not see it.

Buyers can review a product once their order with it is marked delivered. Reviews appear on the product page at once; hide or show one under **Reviews** in the dashboard.

## Every week

- Check that the nightly backup ran ([backup and restore](../deployment/backup-and-restore.md)), or ask your maintainer to.
- Compare **Cash still to collect** with what your couriers owe you.
- Count a few items and correct the stock if needed.
