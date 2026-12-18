const path = require("path");
const productService = require("../../services/product.service");
const categoryService = require("../../services/category.service");
const tagService = require("../../services/tag.service");
const productImageService = require("../../services/productImage.service");
const config = require("../../config/config");
const { paginate } = require("../../lib/paginate");
const { slugify } = require("../../lib/slug");
const { isValidPriceFormat } = require("../../lib/pricing");

const {
  deletePublicUpload,
  moveGalleryFiles,
  deleteGalleryDir,
  deletePrivateDownload,
  discardUploads,
} = require("../../lib/files");
const db = require("../../db/database");

const thumbnails = require("../../lib/thumbnails");

function thumbnailsActive() {
  return config.site.galleryThumbnailsEnabled && thumbnails.isSharpAvailable();
}

function toIdArray(value) {
  return []
    .concat(value || [])
    .filter((v) => typeof v === "string" && v.trim());
}

function renderDashboard(req, res) {
  try {
    const categories = categoryService.getAllCategories();

    let activeCategory = (req.query.category || "").trim();
    const validFilter =
      activeCategory === "uncategorized" ||
      categories.some((c) => c.id === activeCategory);
    if (!validFilter) activeCategory = "";

    const q = (req.query.q || "").trim();

    const reorderEnabled = !activeCategory && !q;

    const params = new URLSearchParams();
    if (activeCategory) params.set("category", activeCategory);
    if (q) params.set("q", q);
    const queryString = params.toString() ? `?${params.toString()}` : "";

    const category = activeCategory || undefined;
    const totalProducts = productService.countAllProducts(category, q);
    const itemsPerPage = config.adminItemsPerPage;

    const page = paginate({
      total: totalProducts,
      perPage: itemsPerPage,
      page: req.params.page,
    });

    if (page.outOfRange) {
      const target =
        page.totalPages === 1
          ? `/admin/dashboard${queryString}`
          : `/admin/dashboard/page/${page.totalPages}${queryString}`;
      return res.redirect(target);
    }

    const startIndex = page.startIndex;
    const products = productService.getAllProductsPage(
      category,
      q,
      itemsPerPage,
      startIndex,
    );

    const email = config.email;
    const emailReady =
      Boolean(email.from) &&
      (email.useSendmail ? Boolean(email.sendmailPath) : Boolean(email.host));

    res.render("admin/dashboard", {
      products,
      totalProducts,
      emailReady,
      startIndex,
      categories,
      activeCategory,
      q,
      reorderEnabled,
      queryString,
      pagination: {
        currentPage: page.currentPage,
        totalPages: page.totalPages,
        hasPreviousPage: page.hasPreviousPage,
        hasNextPage: page.hasNextPage,
      },
    });
  } catch (error) {
    console.error("renderDashboard failed:", error);
    res.status(500).send("Error reading product data.");
  }
}

function renderAddProductPage(req, res) {
  res.render("admin/add-product", {
    categories: categoryService.getAllCategories(),
    tagsValue: "",
    galleryImages: [],
  });
}

function renderEditProductPage(req, res) {
  try {
    const product = productService.getProductById(req.params.id);
    if (!product) return res.redirect("/admin/dashboard");
    res.render("admin/edit-product", {
      product,
      categories: categoryService.getAllCategories(),
      tagsValue: tagService
        .getTagsForProduct(product.id)
        .map((t) => t.name)
        .join(", "),
      galleryImages: productImageService.getImagesForProduct(product.id),
    });
  } catch (error) {
    console.error("renderEditProductPage failed:", error);
    res.redirect("/admin/dashboard");
  }
}

function getProductById(req, res) {
  try {
    const product = productService.getProductById(req.params.id);
    if (product) {
      res.json({ success: true, product });
    } else {
      res.status(404).json({ success: false, message: "Product not found" });
    }
  } catch (error) {
    console.error("getProductById failed:", error);
    res
      .status(500)
      .json({ success: false, message: "Error reading product data." });
  }
}

async function createProduct(req, res) {
  let saved = false;
  try {
    if (!isValidPriceFormat(req.body.price)) {
      discardUploads(req.files);
      return res.status(400).json({
        success: false,
        message: 'Price must be in "XX.XX" format (e.g. "19.99").',
      });
    }

    const imageFile = req.files?.image?.[0];
    const productFile = req.files?.productfile?.[0];

    const newProduct = {
      id: (slugify(req.body.name) || "product") + "-" + Date.now(),
      name: req.body.name,
      price: req.body.price,
      text: req.body.text || "",
      filename: productFile
        ? productFile.filename
        : path.basename(req.body.filename || ""),
      image: imageFile ? `/uploads/${imageFile.filename}` : "",
      description: req.body.description || "",
      sticky: req.body.sticky ? 1 : 0,
      category_id: req.body.category_id || null,
      service_message: req.body.service_message || "",
      site_url: req.body.site_url || "",
      live_demo: req.body.live_demo || "",
      noindex: req.body.noindex ? 1 : 0,
    };

    db.transaction(() => {
      productService.createProduct(newProduct);
      tagService.setProductTags(newProduct.id, req.body.tags);
    })();
    saved = true;

    const galleryFiles = req.files?.gallery || [];
    if (galleryFiles.length) {
      const paths = moveGalleryFiles(newProduct.id, galleryFiles);
      const thumbs = thumbnailsActive()
        ? await thumbnails.generateThumbs(paths)
        : [];
      productImageService.addImages(newProduct.id, paths, thumbs);
    }

    res.status(201).json({ success: true, product: newProduct });
  } catch (error) {
    console.error("Error saving product:", error);
    discardUploads(saved ? { gallery: req.files?.gallery } : req.files);
    res.status(500).json({ success: false, message: "Error saving product." });
  }
}

async function updateProduct(req, res) {
  let committed = false;
  try {
    const existing = productService.getProductById(req.params.id);
    if (!existing) {
      discardUploads(req.files);
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
    }

    if (!isValidPriceFormat(req.body.price)) {
      discardUploads(req.files);
      return res.status(400).json({
        success: false,
        message: 'Price must be in "XX.XX" format (e.g. "19.99").',
      });
    }

    const imageFile = req.files?.image?.[0];
    const productFile = req.files?.productfile?.[0];
    const imagePath = imageFile
      ? `/uploads/${imageFile.filename}`
      : existing.image;
    const filename = productFile ? productFile.filename : existing.filename;

    const changes = {
      image: imagePath,
      filename,
      sticky: req.body.sticky ? 1 : 0,
      category_id: req.body.category_id || null,
      service_message: req.body.service_message || "",
      site_url: req.body.site_url || "",
      live_demo: req.body.live_demo || "",
      noindex: req.body.noindex ? 1 : 0,
    };
    for (const field of ["name", "price", "text", "description"]) {
      if (req.body[field] !== undefined) changes[field] = req.body[field];
    }

    const removedImages = [];
    const updatedProduct = db.transaction(() => {
      const updated = productService.updateProduct(req.params.id, changes);
      if (req.body.tags !== undefined) {
        tagService.setProductTags(req.params.id, req.body.tags);
      }
      for (const imageId of toIdArray(req.body.delete_images)) {
        const removed = productImageService.deleteImage(req.params.id, imageId);
        if (removed) removedImages.push(removed);
      }
      return updated;
    })();
    committed = true;

    if (imageFile && existing.image && existing.image !== imagePath) {
      deletePublicUpload(existing.image);
    }
    for (const removed of removedImages) {
      deletePublicUpload(removed.path);
      if (removed.thumb_path) deletePublicUpload(removed.thumb_path);
    }

    const galleryFiles = req.files?.gallery || [];
    if (galleryFiles.length) {
      const paths = moveGalleryFiles(req.params.id, galleryFiles);
      const thumbs = thumbnailsActive()
        ? await thumbnails.generateThumbs(paths)
        : [];
      productImageService.addImages(req.params.id, paths, thumbs);
    }

    res.json({ success: true, product: updatedProduct });
  } catch (error) {
    console.error("Error updating product:", error);
    discardUploads(committed ? { gallery: req.files?.gallery } : req.files);
    res
      .status(500)
      .json({ success: false, message: "Error updating product." });
  }
}

function reorderProducts(req, res) {
  try {
    const { order } = req.body || {};

    if (!Array.isArray(order) || order.some((id) => typeof id !== "string")) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid order payload." });
    }

    const known = new Set(productService.getAllProducts().map((p) => p.id));
    if (
      new Set(order).size !== order.length ||
      order.some((id) => !known.has(id))
    ) {
      return res.status(400).json({
        success: false,
        message:
          "The order names an unknown or repeated product. Reload and try again.",
      });
    }

    productService.reorderProducts(order);
    res.json({ success: true });
  } catch (error) {
    console.error("Error saving product order:", error);
    res
      .status(500)
      .json({ success: false, message: "Error saving product order." });
  }
}

function deleteProduct(req, res) {
  try {
    const product = productService.getProductById(req.params.id);
    if (!product) {
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
    }
    const images = productImageService.getImagesForProduct(product.id);

    if (!productService.deleteProduct(product.id)) {
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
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
    if (
      product.filename &&
      productService.countFileReferences({ filename: product.filename }) === 0
    ) {
      deletePrivateDownload(product.filename);
    }

    res.json({ success: true, message: "Product deleted" });
  } catch (error) {
    console.error("Error deleting product:", error);
    res
      .status(500)
      .json({ success: false, message: "Error deleting product." });
  }
}

module.exports = {
  renderDashboard,
  renderAddProductPage,
  renderEditProductPage,
  getProductById,
  createProduct,
  updateProduct,
  reorderProducts,
  deleteProduct,
};
