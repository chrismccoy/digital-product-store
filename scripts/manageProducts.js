#!/usr/bin/env node

require("dotenv").config();

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const db = require("../db/database");
const productService = require("../services/product.service");
const transactionService = require("../services/transaction.service");
const categoryService = require("../services/category.service");
const tagService = require("../services/tag.service");
const productImageService = require("../services/productImage.service");
const thumbnails = require("../lib/thumbnails");
const config = require("../config/config");
const {
  deletePublicUpload,
  deleteGalleryDir,
  deletePrivateDownload,
  privateDownloadPath,
} = require("../lib/files");
const { slugify } = require("../lib/slug");
const {
  validateAndFormatPrice,
  isValidPriceFormat,
} = require("../lib/pricing");

const UPLOADS_DIR = path.join(__dirname, "../public/uploads");
const DOWNLOADS_DIR = path.join(__dirname, "../private_downloads");
const GALLERIES_DIR = path.join(__dirname, "../public/galleries");

const PRODUCT_ID_RE = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VALUE_FLAGS = [
  "name",
  "price",
  "id",
  "text",
  "filename",
  "image",
  "description",
  "category",
  "service-message",
  "serviceMessage",
  "tags",
  "tag",
  "site-url",
  "site_url",
  "live-demo",
  "live_demo",
  "gallery",
  "email",
  "first",
  "last",
];

function checkValueFlags(argv) {
  for (const key of VALUE_FLAGS) {
    if (argv[key] === true) {
      throw new Error(`Error: --${key} needs a value, such as --${key}="...".`);
    }
  }
}

function copyImageFile(filePath, copied) {
  const ext = path.extname(filePath).toLowerCase();
  const destName = `product-${Date.now()}-${crypto.randomBytes(2).toString("hex")}${ext}`;
  const destPath = path.join(UPLOADS_DIR, destName);
  fs.copyFileSync(filePath, destPath);
  copied.push(destPath);
  return `/uploads/${destName}`;
}

function copyProductFile(filePath, copied) {
  const unique = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const destName = `${unique}-${path.basename(filePath)}`;
  const destPath = path.join(DOWNLOADS_DIR, destName);
  fs.copyFileSync(filePath, destPath);
  copied.push(destPath);
  return destName;
}

function copyGalleryFiles(localPaths, productId) {
  if (!localPaths.length) return [];
  const dir = path.join(GALLERIES_DIR, productId);
  fs.mkdirSync(dir, { recursive: true });
  return localPaths.map((filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    const destName = `gallery-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    fs.copyFileSync(filePath, path.join(dir, destName));
    const web = `/galleries/${productId}/${destName}`;
    console.log(`Copied screenshot → ${web}`);
    return web;
  });
}

function removeCopies(copied, productId) {
  for (const file of copied) fs.rmSync(file, { force: true });
  if (productId && PRODUCT_ID_RE.test(productId)) {
    fs.rmSync(path.join(GALLERIES_DIR, productId), {
      recursive: true,
      force: true,
    });
  }
}

function isUrl(value) {
  return value.startsWith("http://") || value.startsWith("https://");
}

function isPath(value) {
  return value.includes("/") || value.includes("\\");
}

function createPrompter() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return {
    question: (query) => new Promise((resolve) => rl.question(query, resolve)),

    confirm: async (query) => {
      const answer = await new Promise((resolve) =>
        rl.question(`${query} (y/N) `, resolve),
      );
      return ["y", "yes"].includes(answer.toLowerCase().trim());
    },

    close: () => rl.close(),
  };
}

function toBool(value) {
  if (value === true) return true;
  return ["1", "true", "yes", "y"].includes(String(value).toLowerCase().trim());
}

async function handleAddProduct(argv) {
  let data;

  if (argv.name && argv.price) {
    console.log("Adding product from command-line arguments...");
    data = { ...argv };
  } else {
    console.log(
      "Welcome to the interactive product creator! Please provide the following details:",
    );
    const prompter = createPrompter();
    try {
      data = {};

      do {
        data.name = (await prompter.question("Product Name: ")).trim();
        if (!data.name) console.log("Product name cannot be empty.");
      } while (!data.name);

      do {
        data.price = await prompter.question('Price (e.g., "49.00"): ');
        if (!isValidPriceFormat(data.price)) {
          console.log('Invalid format. Please use "XX.XX".');
        }
      } while (!isValidPriceFormat(data.price));

      data.id = await prompter.question(
        "Product ID (optional, press Enter to auto-generate): ",
      );
      data.text = await prompter.question("Short description/tagline: ");
      data.filename = await prompter.question(
        "Product file (filename if already in private_downloads/, or full path to copy): ",
      );
      data.image = await prompter.question(
        "Image (URL or full path to a local image file): ",
      );
      data.description = await prompter.question(
        "Longer description (for shop page): ",
      );

      data.sticky = await prompter.confirm(
        "Pin this product to the top of the shop (sticky)?",
      );

      data.private = await prompter.confirm(
        "Make this product private (unlisted, reachable only by its direct link)?",
      );

      const categories = categoryService.getAllCategories();
      if (categories.length) {
        console.log("Available categories:");
        categories.forEach((c) => console.log(`  ${c.id}  (${c.name})`));
        data.category = await prompter.question(
          "Category ID (optional, press Enter for none): ",
        );
      } else {
        console.log(
          "No categories exist yet (create them in the admin panel). Leaving uncategorized.",
        );
        data.category = "";
      }

      data.serviceMessage = await prompter.question(
        "Message for buyers when there is no file (optional): ",
      );

      data.tags = await prompter.question("Tags (comma-separated, optional): ");
      data.site_url = await prompter.question("Website URL (optional): ");
      data.live_demo = await prompter.question("Live demo URL (optional): ");
      data.gallery = await prompter.question(
        "Screenshot image paths (comma-separated local files, optional): ",
      );
    } finally {
      prompter.close();
    }
  }

  const name = String(data.name || "").trim();
  if (!name) throw new Error("Error: The product name cannot be empty.");

  let id = String(data.id || "").trim();
  if (!id) {
    id = slugify(name);
    if (!id) {
      throw new Error(
        `Error: Could not make a product ID from the name "${name}". Pass one with --id="...".`,
      );
    }
    console.log(`Auto-generated Product ID: ${id}`);
  }
  if (!PRODUCT_ID_RE.test(id)) {
    throw new Error(
      `Error: The product ID "${id}" may only contain letters, digits, "-" and "_", ` +
        "and must start with a letter or digit.",
    );
  }
  if (productService.getProductById(id)) {
    throw new Error(
      `Error: A product with the ID "${id}" already exists. Please choose a unique ID.`,
    );
  }

  const price = validateAndFormatPrice(data.price);
  const sticky = toBool(data.sticky) ? 1 : 0;
  const noindex = toBool(data.private || data.noindex) ? 1 : 0;

  const categoryId = (data.category || "").toString().trim() || null;
  if (categoryId && !categoryService.getCategoryById(categoryId)) {
    throw new Error(
      `Error: Category "${categoryId}" not found. Leave it blank, or create the category in the admin panel first.`,
    );
  }

  const serviceMessage = (
    data.serviceMessage ||
    data["service-message"] ||
    ""
  ).toString();
  const siteUrl = (data.site_url || data["site-url"] || "").toString().trim();
  const liveDemo = (data.live_demo || data["live-demo"] || "")
    .toString()
    .trim();
  const tagsInput = (data.tags || data.tag || "").toString();

  const imageInput = String(data.image || "").trim();
  if (imageInput && !isUrl(imageInput) && !fs.existsSync(imageInput)) {
    throw new Error(`Image file not found: "${imageInput}"`);
  }
  const fileInput = String(data.filename || "").trim();
  if (fileInput && isPath(fileInput) && !fs.existsSync(fileInput)) {
    throw new Error(`Product file not found: "${fileInput}"`);
  }
  if (
    fileInput &&
    !isPath(fileInput) &&
    !fs.existsSync(privateDownloadPath(fileInput))
  ) {
    console.warn(
      `Warning: private_downloads/${path.basename(fileInput)} does not exist yet; ` +
        "buyers cannot download it until the file is added.",
    );
  }
  const galleryPaths = String(data.gallery || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  for (const p of galleryPaths) {
    if (!fs.existsSync(p)) throw new Error(`Gallery image not found: "${p}"`);
  }

  const copied = [];
  let newProduct;
  try {
    let image = imageInput;
    if (imageInput && !isUrl(imageInput)) {
      image = copyImageFile(imageInput, copied);
      console.log(`Copied image → ${image}`);
    }
    let filename = path.basename(fileInput);
    if (fileInput && isPath(fileInput)) {
      filename = copyProductFile(fileInput, copied);
      console.log(`Copied product file → private_downloads/${filename}`);
    }
    const galleryWeb = copyGalleryFiles(galleryPaths, id);
    const thumbs =
      galleryWeb.length &&
      config.site.galleryThumbnailsEnabled &&
      thumbnails.isSharpAvailable()
        ? await thumbnails.generateThumbs(galleryWeb)
        : [];

    newProduct = {
      id,
      name,
      price,
      text: data.text || "",
      filename,
      image,
      description: data.description || "",
      sticky,
      noindex,
      category_id: categoryId,
      service_message: serviceMessage,
      site_url: siteUrl,
      live_demo: liveDemo,
    };

    db.transaction(() => {
      productService.createProduct(newProduct);
      if (tagsInput.trim()) tagService.setProductTags(id, tagsInput);
      if (galleryWeb.length)
        productImageService.addImages(id, galleryWeb, thumbs);
    })();

    if (tagsInput.trim()) console.log(`  Tags set: ${tagsInput.trim()}`);
    if (galleryWeb.length)
      console.log(`  Screenshots added: ${galleryWeb.length}`);
  } catch (err) {
    removeCopies(copied, id);
    throw err;
  }

  console.log("\nSuccess! Product has been added to the database:");
  console.log(JSON.stringify(newProduct, null, 2));
}

async function handleGrantAccess(argv) {
  let productId, email, firstName, lastName;
  const grantId = argv.grant === true ? "" : String(argv.grant || "");

  if (grantId && argv.email && argv.first && argv.last) {
    productId = grantId;
    email = argv.email;
    firstName = argv.first;
    lastName = argv.last;
  } else {
    const prompter = createPrompter();
    try {
      do {
        productId =
          grantId ||
          (await prompter.question("Product ID to grant access to: "));
        if (!productId) console.log("Product ID cannot be empty.");
      } while (!productId);

      email = argv.email || (await prompter.question("Customer email: "));
      firstName =
        argv.first || (await prompter.question("Customer first name: "));
      lastName = argv.last || (await prompter.question("Customer last name: "));
    } finally {
      prompter.close();
    }
  }

  email = String(email || "").trim();
  firstName = String(firstName || "").trim();
  lastName = String(lastName || "").trim();
  if (!EMAIL_RE.test(email)) {
    throw new Error(`Error: "${email}" is not a valid customer email address.`);
  }
  if (!firstName || !lastName) {
    throw new Error("Error: The customer's first and last name are required.");
  }

  const product = productService.getProductById(String(productId).trim());
  if (!product) {
    throw new Error(`Error: Product with ID "${productId}" not found.`);
  }

  const transactionId = `MANUAL-${crypto.randomUUID()}`;

  transactionService.appendTransaction({
    id: transactionId,
    orderId: `MANUAL-ORDER-${crypto.randomUUID()}`,
    purchaseDate: new Date().toISOString(),
    product: {
      id: product.id,
      name: product.name,
      price: product.price,
    },
    payer: { email, firstName, lastName },
  });

  console.log(`\nAccess granted! Transaction record created:`);
  console.log(`   Transaction ID : ${transactionId}`);
  console.log(`   Product        : ${product.name} (${product.id})`);
  console.log(`   Customer       : ${firstName} ${lastName} <${email}>`);
  console.log(
    `\n   The customer can download their file from the Redownload page`,
  );
  console.log(
    `   by entering this Transaction ID together with their email address.`,
  );
}

async function handleDeleteProduct(productIdToDelete, deleteFile = false) {
  const product = productService.getProductById(productIdToDelete);

  if (!product) {
    throw new Error(`Error: Product with ID "${productIdToDelete}" not found.`);
  }

  console.log("\nFound product to delete:");
  console.log(JSON.stringify(product, null, 2));

  const prompter = createPrompter();
  let confirmed;
  try {
    confirmed = await prompter.confirm(
      `Are you sure you want to permanently delete "${product.name}" (ID: ${product.id})?`,
    );
  } finally {
    prompter.close();
  }
  if (!confirmed) {
    console.log("\nDeletion cancelled by user.");
    return;
  }

  const images = productImageService.getImagesForProduct(product.id);
  if (!productService.deleteProduct(product.id)) {
    throw new Error(`Error: Product "${product.id}" could not be deleted.`);
  }

  if (
    product.image &&
    productService.countFileReferences({ image: product.image }) === 0
  ) {
    deletePublicUpload(product.image);
  }
  for (const img of images) {
    if (img.path && img.path.startsWith("/uploads/"))
      deletePublicUpload(img.path);
    if (img.thumb_path && img.thumb_path.startsWith("/uploads/")) {
      deletePublicUpload(img.thumb_path);
    }
  }
  deleteGalleryDir(product.id);

  if (product.filename) {
    const stillUsed =
      productService.countFileReferences({ filename: product.filename }) > 0;
    if (!deleteFile) {
      console.log(
        `  Kept downloadable file: private_downloads/${product.filename} (use --delete-file to remove it)`,
      );
    } else if (stillUsed) {
      console.log(
        `  Kept downloadable file: private_downloads/${product.filename} (another product still uses it)`,
      );
    } else if (fs.existsSync(privateDownloadPath(product.filename))) {
      deletePrivateDownload(product.filename);
      console.log(
        `  Deleted downloadable file: private_downloads/${path.basename(product.filename)}`,
      );
    } else {
      console.log(
        `  Downloadable file not found on disk (nothing to delete): ${product.filename}`,
      );
    }
  }

  console.log(`\nSuccess! Product "${product.id}" has been deleted.`);
}

function parseArgs() {
  const args = process.argv.slice(2);
  const argv = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const body = arg.substring(2);
      const eq = body.indexOf("=");
      if (eq !== -1) {
        argv[body.slice(0, eq)] = body.slice(eq + 1);
      } else if (i + 1 < args.length && !args[i + 1].startsWith("--")) {
        argv[body] = args[i + 1];
        i++;
      } else {
        argv[body] = true;
      }
    } else if (arg === "-h") {
      argv.help = true;
    }
  }

  return argv;
}

function showHelp() {
  console.log(`
  Product Catalog Management Script

  Reads from and writes to the SQLite database at db/store.db, or at the path in
  DB_PATH (from the environment or .env). Changes take effect immediately, with no
  server restart required.

  Run it from the project folder with "npm run products -- [options]" or
  "node scripts/manageProducts.js [options]".

  Usage:
    node scripts/manageProducts.js [options]

  Options:
    --name="<name>"       Product display name.
    --price="<price>"     Product price in "XX.XX" format.
    --id="<id>"           (Optional) Unique product ID: letters, digits, "-" and "_".
                          Auto-generated from the name if omitted.
    --text="..."          Short product description or tagline.
    --filename="..."      Downloadable file. Pass a bare filename (e.g., product-v1.zip) if
                          the file is already in private_downloads/, or a full path to a local
                          file and it will be copied into private_downloads/ under a unique
                          name (buyers still download it under its original name).
    --image="..."         Product thumbnail. Pass a URL (https://...) or a full path to a
                          local image file and it will be copied into public/uploads/
                          automatically.
    --description="..."   Longer product description.
    --sticky              Pin the product to the top of the shop grid.
    --private             Hide the product from the shop grid, category and tag pages,
                          and the sitemap, and ask search engines not to list it. It stays
                          reachable only by its direct URL (a private product link).
    --category="<id>"     Assign the product to an existing category by its ID.
                          Must match a category created in the admin panel.
    --service-message="..." Message shown to buyers after purchase when the product
                          has no downloadable file (e.g. a service you deliver later).
    --tags="a, b, c"      Comma-separated tags. New tags are created automatically.
    --site-url="..."      Optional website link shown as a button on the product page.
    --live-demo="..."     Optional live-demo link shown as a button on the product page.
    --gallery="a.png,b.png" Comma-separated local screenshot paths. Each is copied into
                          public/galleries/<id>/. Thumbnails are generated when the
                          gallery-thumbnail setting and the sharp package are both enabled.

    --delete <id>         Permanently deletes the product with the specified ID. Also removes
                          its thumbnail image and gallery screenshots (with thumbnails) from
                          disk. The downloadable file is kept unless --delete-file is passed.
    --delete-file         Used with --delete: also delete the product's downloadable file
                          from private_downloads/, unless another product still uses it.
                          Off by default so the file is kept.

    --grant <id>          Grants a customer access to a product by creating a manual
                          transaction record. The customer can then use the Redownload
                          page with the generated Transaction ID and their email address.
      --email="..."         Customer's email address.
      --first="..."         Customer's first name.
      --last="..."          Customer's last name.

    -h, --help            Show this help message.

  Examples:
    # Add a product using interactive prompts:
    node scripts/manageProducts.js

    # Add a product using command-line arguments:
    node scripts/manageProducts.js --name="New Gadget" --price="49.99"

    # Add a sticky product in a category:
    node scripts/manageProducts.js --name="New Gadget" --price="49.99" --sticky --category="tools"

    # Add a private product (unlisted, shareable only by its direct link):
    node scripts/manageProducts.js --name="Secret Deal" --price="9.99" --private

    # Add a product with tags, links and screenshots:
    node scripts/manageProducts.js --name="New Gadget" --price="49.99" \\
      --tags="web, tailwind" --site-url="https://example.com" \\
      --live-demo="https://demo.example.com" --gallery="./a.png,./b.png"

    # Delete a product (keeps the downloadable file):
    node scripts/manageProducts.js --delete new-gadget

    # Delete a product and its downloadable file:
    node scripts/manageProducts.js --delete new-gadget --delete-file

    # Grant a customer access to a product (interactive):
    node scripts/manageProducts.js --grant

    # Grant a customer access to a product (one-liner):
    node scripts/manageProducts.js --grant=my-product --email="jane@example.com" --first="Jane" --last="Doe"
  `);
}

async function main() {
  const argv = parseArgs();

  if (argv.help) {
    showHelp();
    return;
  }

  checkValueFlags(argv);

  if (argv.delete !== undefined) {
    if (typeof argv.delete !== "string" || argv.delete.trim() === "") {
      throw new Error("Error: --delete flag requires a valid product ID.");
    }
    await handleDeleteProduct(argv.delete.trim(), toBool(argv["delete-file"]));
  } else if (argv.grant !== undefined) {
    await handleGrantAccess(argv);
  } else {
    await handleAddProduct(argv);
  }
}

main().catch((error) => {
  console.error(`\n${error.message}`);
  process.exit(1);
});
