# Deliberate demo bugs

This tiny shop intentionally contains three defects for browser reproduction exercises. The test IDs below are stable selectors; all interactive form controls and buttons in the shop also have a unique `data-testid`.

## 1. Login accepts invalid credentials

- **Expected:** Reject unknown email/password combinations and show an authentication error.
- **Actual:** Any non-empty email and password submit successfully and show “Welcome back! You are signed in.”
- **Reproduce:** Fill `[data-testid="login-email"]` with `nobody@example.test`, fill `[data-testid="login-password"]` with `wrong-password`, then click `[data-testid="login-submit"]`.

## 2. Add to cart adds two units

- **Expected:** Clicking Add to cart once adds one unit of the product.
- **Actual:** A single click adds two units and the cart count shows `2`.
- **Reproduce:** Click `[data-testid="add-mug"]` once; inspect `[data-testid="quantity-mug"]` and `[data-testid="cart-count"]`.

## 3. Subtotal ignores item quantity

- **Expected:** Subtotal equals each product's price multiplied by its quantity.
- **Actual:** Subtotal includes each product's price only once, regardless of quantity. For example, two $12 mugs show `$12.00` instead of `$24.00`.
- **Reproduce:** Click `[data-testid="add-mug"]` once; inspect `[data-testid="cart-subtotal"]`.

## Other controls

- `data-testid="add-tote"` and `data-testid="add-notebook"` add the other products.
- `data-testid="remove-mug"`, `remove-tote`, and `remove-notebook` remove the corresponding cart line when present.
- `data-testid="checkout-button"` displays a demo checkout message when the cart is not empty.
