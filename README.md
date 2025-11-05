# Digital Product Store

This is a webapp for selling downloadable files and services, with payment handled through PayPal. It can run as a full catalog with categories and tags, or as a sales page for a single product. Buyers get their download right after paying and can come back later to download again. Store owners manage products, sales, and every site setting from a private admin panel.

## Managing Products

- Lets the owner add a product with a name, price, short tagline, longer description, and thumbnail image with a live preview.
- Lets the owner attach a downloadable file to a product, or leave it off for services delivered later.
- Lets the owner add up to 10 screenshots to a product and remove existing ones when editing.
- Lets the owner add tags by typing them and pressing comma or Enter, with each tag shown as a removable chip.
- Lets the owner assign each product to a category.
- Lets the owner add optional website and live demo links to a product.
- Lets the owner mark a product as featured so it stays pinned to the top of the shop.
- Lets the owner make a product private, so it is hidden from the shop and only reachable by its direct link.
- Lets the owner edit any product and keep the current file or image when no new one is chosen.
- Lets the owner delete a product after a confirmation step, which also removes its images.
- Lets the owner drag products into a new order that the shop then follows, when no search or filter is active.
- Lets the owner search the product list by name or ID and filter it by category or by products with no category.
- Splits the admin product list into pages and shows the total product count.
- Checks that prices are entered as dollars and cents before saving.
- Shows a confirmation message after a product is saved or deleted, and a prompt to add a first product when the list is empty.
- Lets the owner add or delete products from the command line, with an option to also delete the product's file.

## Store Settings

- Lets the owner change the site title, home link text and address, contact link, and footer domain.
- Lets the owner edit the shop's welcome heading, highlighted word, small label above it, and subtitle.
- Lets the owner edit the header link label and the footer rights text, with the year updating on its own.
- Lets the owner edit the headings on the contact page.
- Lets the owner set how many products show per page in the shop and in the admin list, and how many purchases show per page.
- Lets the owner switch between a full shop and single product mode, and pick which product to sell.
- Lets the owner upload or remove the default image used for products without a picture.
- Applies every settings change right away without restarting the site.
- Groups settings into tabs and remembers the open tab in the page address.
- Can make smaller preview copies of screenshots for faster pages, which needs an optional image tool installed and is off by default.
- Lets the owner change the admin username and password after entering the current password.

## Shopping

- Shows products in a grid with a picture, name, description, price, and a details button.
- Labels free products as Free and pinned products as Featured.
- Gives a free product's download from its page with one click, with no payment or email needed.
- Shows a product page with the name, tagline, category, tags, and buttons for the product website and live demo when set.
- Shows product screenshots in a gallery that opens a full screen viewer.
- Lets shoppers move through screenshots in the viewer with arrow buttons, keyboard arrows, or a thumbnail strip, and save any image.
- Splits the shop into numbered pages with previous and next links.
- Shows a default picture for products without one, or when a picture fails to load.
- Can run in single product mode, where visitors see one product's purchase page instead of a catalog.

## Browsing and Categories

- Lets shoppers open a category page that lists every product in that category under its own heading.
- Lets shoppers open a tag page that lists every product with that tag.
- Shows each product's category and up to four tags on its shop card as clickable links.
- Offers a category filter bar above the shop grid, which stays off until turned on in settings.
- Lists only categories that contain visible products in the filter bar.
- Lets the owner create, rename in place, and delete categories from the admin panel.
- Shows how many products are in each category.
- Moves products to uncategorized when their category is deleted, after a confirmation step.
- Shows a message when no categories exist yet.

## Email and Messages

- Sends buyers a receipt email with the product, amount paid, transaction ID, date, and a link to the download again page.
- Sends email through the server's own mail program or an outside mail server, chosen in the admin panel.
- Lets the owner set the receipt subject line and the sender name and address.
- Warns on the admin dashboard when email is not set up yet, while sales and downloads keep working.
- Provides a contact page where visitors send their name, email, and a message to the store's email address.
- Checks the contact form and shows a note next to each field that needs fixing.
- Sends replies to contact messages straight to the visitor's email address.
- Limits the contact form to 5 messages per 15 minutes from one visitor.
- Includes a command line test that sends a sample email to check the mail settings.

## Sales and Orders

- Lists every completed purchase with the date, product, buyer, amount, and transaction ID, newest first.
- Searches purchases by buyer email, name, product, or ID.
- Splits the purchase list into pages and shows the total count.
- Shows a detail page for each purchase with a link to the product, or a note when the product no longer exists.
- Shows whether the receipt email was sent and lets the owner send it again.
- Lets the owner email the buyer directly from the purchase detail page.
- Shows a message when there are no purchases yet or a search finds nothing.
- Lets the owner grant a customer access to a product from the command line, so the customer can use the download again page.

## Search Engines and Sharing

- Adds page titles, descriptions, and preview details used when links are shared on social sites and chat apps.
- Gives search engines product details such as name, price, and availability.
- Builds a sitemap of the home page, products, categories, and tags on its own.
- Tells search engines to skip the admin area.
- Keeps private products, checkout pages, and filtered shop views out of search results.
- Offers a switch that asks search engines not to list the store, for use before launch.
- Lets the owner set the site address, a default description, and a Twitter or X handle for shared links.
- Lets the owner upload or remove a fallback image for shared links.

## Downloads and Delivery

- Shows a download button right after a successful purchase.
- Keeps product files in a private folder that can only be reached after a verified purchase.
- Makes each download link work once and expire after 15 minutes by default.
- Lets buyers download again later by entering their transaction ID and the email used at checkout.
- Limits download again lookups to 10 tries per 15 minutes to stop guessing.
- Shows a custom message instead of a download button for products with no file, such as services.
- Uses a store wide default message for products that have no file and no message of their own.

## Security and Privacy

- Protects the admin panel with a username and password sign in.
- Stores the admin password in a protected, unreadable form once it is changed in settings.
- Requires a new admin password to be at least 8 characters and typed twice.
- Blocks sign in after 5 failed attempts within 15 minutes.
- Can limit the admin panel to a list of approved internet addresses, which is off by default.
- Signs the owner out after 24 hours by default, with a sign out button in the admin sidebar.
- Accepts only image files for product pictures and screenshots, with a 500 MB upload limit by default.

## Limiting the Admin Area by IP Address

Set `ADMIN_ALLOWED_IPS` to a comma-separated list of IPv4 or IPv6 addresses and ranges to restrict the admin sign in, dashboard, admin actions, uploads, and admin scripts to those addresses. Anyone else gets an "Access denied" page. The store stays public. Leave it unset to allow everyone.

```
ADMIN_ALLOWED_IPS=203.0.113.4, 192.168.1.0/24, 2001:db8::/32, ::1, 127.0.0.1
```

`TRUST_PROXY` must also be set when you use a list, otherwise the app only sees the proxy's address and refuses to start. A list needs `TRUST_PROXY` set explicitly, even in live PayPal mode, where an unset `TRUST_PROXY` otherwise means one proxy hop. `TRUST_PROXY=true` trusts every hop, so with a list it is only safe when the proxy overwrites `X-Forwarded-For`. This is only safe behind a proxy that overwrites `X-Forwarded-For` rather than passing the visitor's own value through. If the proxy does not, visitors can fake an allowed address.

To reach the admin area through an SSH tunnel, add `127.0.0.1, ::1` to the list.

The older `ADMIN_IP_ALLOWLIST` setting is no longer read. Rename it to `ADMIN_ALLOWED_IPS`.

## Payments and Checkout

- Takes payment through a PayPal button on each product page, which needs a PayPal account set up for the store.
- Confirms each payment with PayPal and checks that the amount paid matches the product price before completing the sale.
- Charges a one time payment in US dollars.
- Shows a purchase complete page with the product, buyer name, email, order number, transaction ID, and date.
- Reminds buyers to save their transaction ID for future downloads.
- Shows a canceled order page that confirms no charge was made, with a link back to try again.
- Shows an error message on the product page when a payment cannot be completed.

## Maintenance Mode

- Shows visitors a maintenance page instead of the store when turned on.
- Lets the signed in owner keep browsing the live store while it is closed to others.
- Keeps the admin panel open during maintenance.
- Lets buyers who are already paying finish checkout and download their file.
- Lets the owner set the brand line, heading, and message on the maintenance page.
- Tells search engines the closure is temporary.

## Pages and Navigation

- Shows a header with a home link and a contact link, hiding the contact link on the contact page itself.
- Shows a breadcrumb trail on product, category, and tag pages.
- Shows a page not found screen with a link back to the shop.
- Adds a back to top button that appears after scrolling down.
- Includes a View site link in the admin sidebar.
- Counts site visits with Plausible analytics, which needs a Plausible account.
