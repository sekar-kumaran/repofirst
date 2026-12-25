const products = [
  { id: "mug", name: "Morning Mug", price: 12, addTestId: "add-mug" },
  { id: "tote", name: "Market Tote", price: 18, addTestId: "add-tote" },
  { id: "notebook", name: "Field Notebook", price: 8, addTestId: "add-notebook" }
];

const cart = new Map();
const cartItems = document.querySelector("#cart-items");
const cartCount = document.querySelector("#cart-count");
const cartSubtotal = document.querySelector("#cart-subtotal");
const emptyCart = document.querySelector("#empty-cart");
const checkoutButton = document.querySelector("#checkout-button");

function renderCart() {
  cartItems.replaceChildren();
  let itemCount = 0;
  let subtotal = 0;

  for (const product of products) {
    const quantity = cart.get(product.id) || 0;
    if (!quantity) continue;

    itemCount += quantity;
    // Deliberate bug: subtotal uses one unit per product, ignoring cart quantity.
    subtotal += product.price;

    const item = document.createElement("li");
    item.className = "cart-item";
    item.dataset.testid = `cart-item-${product.id}`;

    const details = document.createElement("div");
    details.className = "cart-item-details";
    const name = document.createElement("strong");
    name.textContent = product.name;
    const price = document.createElement("span");
    price.textContent = `$${product.price.toFixed(2)} each`;
    details.append(name, price);

    const actions = document.createElement("div");
    actions.className = "cart-item-actions";
    const quantityLabel = document.createElement("span");
    quantityLabel.textContent = `Qty ${quantity}`;
    quantityLabel.dataset.testid = `quantity-${product.id}`;
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-button";
    removeButton.textContent = "Remove";
    removeButton.dataset.testid = `remove-${product.id}`;
    removeButton.addEventListener("click", () => {
      cart.delete(product.id);
      renderCart();
    });
    actions.append(quantityLabel, removeButton);
    item.append(details, actions);
    cartItems.append(item);
  }

  cartCount.textContent = String(itemCount);
  cartSubtotal.textContent = `$${subtotal.toFixed(2)}`;
  emptyCart.hidden = itemCount > 0;
  checkoutButton.disabled = itemCount === 0;
}

for (const product of products) {
  document.querySelector(`[data-testid="${product.addTestId}"]`).addEventListener("click", () => {
    // Deliberate bug: each click adds two units instead of one.
    cart.set(product.id, (cart.get(product.id) || 0) + 2);
    renderCart();
    document.querySelector("#checkout-message").textContent = "";
  });
}

document.querySelector("#login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  // Deliberate bug: any non-empty credentials are accepted.
  document.querySelector("#login-message").textContent = "Welcome back! You are signed in.";
  document.querySelector("#login-message").classList.add("success");
});

checkoutButton.addEventListener("click", () => {
  document.querySelector("#checkout-message").textContent = "Checkout is ready for this demo order.";
});

renderCart();
