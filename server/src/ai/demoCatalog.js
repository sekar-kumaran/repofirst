export const DEMO_APP_CATALOG = {
  appName: "Repro Shop",
  basePath: "/",
  description:
    "Single-page sample shop with a customer login form, three products (Morning Mug $12.00, Market Tote $18.00, Field Notebook $8.00), and a shopping cart.",
  pages: [
    {
      path: "/",
      name: "Repro Shop Home",
      description:
        "Contains the Sign in panel, product catalog cards, and shopping cart sidebar with quantity, subtotal, and checkout controls.",
    },
  ],
  products: [
    { id: "mug", name: "Morning Mug", price: 12, formattedPrice: "$12.00" },
    { id: "tote", name: "Market Tote", price: 18, formattedPrice: "$18.00" },
    { id: "notebook", name: "Field Notebook", price: 8, formattedPrice: "$8.00" },
  ],
  selectors: [
    {
      testId: "login-email",
      selector: '[data-testid="login-email"]',
      area: "login",
      element: "input[type=email]",
      purpose: "Customer login email input field.",
    },
    {
      testId: "login-password",
      selector: '[data-testid="login-password"]',
      area: "login",
      element: "input[type=password]",
      purpose: "Customer login password input field.",
    },
    {
      testId: "login-submit",
      selector: '[data-testid="login-submit"]',
      area: "login",
      element: "button[type=submit]",
      purpose: "Submits the login form and updates #login-message feedback text.",
      knownBehavior: 'Shows "Welcome back! You are signed in." for any non-empty credentials.',
    },
    {
      testId: "add-mug",
      selector: '[data-testid="add-mug"]',
      area: "catalog",
      element: "button",
      purpose: "Adds Morning Mug ($12.00) to the cart.",
      knownBehavior: "Currently adds 2 units per click instead of 1.",
    },
    {
      testId: "add-tote",
      selector: '[data-testid="add-tote"]',
      area: "catalog",
      element: "button",
      purpose: "Adds Market Tote ($18.00) to the cart.",
      knownBehavior: "Currently adds 2 units per click instead of 1.",
    },
    {
      testId: "add-notebook",
      selector: '[data-testid="add-notebook"]',
      area: "catalog",
      element: "button",
      purpose: "Adds Field Notebook ($8.00) to the cart.",
      knownBehavior: "Currently adds 2 units per click instead of 1.",
    },
    {
      testId: "quantity-mug",
      selector: '[data-testid="quantity-mug"]',
      area: "cart",
      element: "span",
      purpose: 'Displays Morning Mug quantity label (e.g. "Qty 1" or "Qty 2").',
    },
    {
      testId: "quantity-tote",
      selector: '[data-testid="quantity-tote"]',
      area: "cart",
      element: "span",
      purpose: 'Displays Market Tote quantity label (e.g. "Qty 1" or "Qty 2").',
    },
    {
      testId: "quantity-notebook",
      selector: '[data-testid="quantity-notebook"]',
      area: "cart",
      element: "span",
      purpose: 'Displays Field Notebook quantity label (e.g. "Qty 1" or "Qty 2").',
    },
    {
      testId: "remove-mug",
      selector: '[data-testid="remove-mug"]',
      area: "cart",
      element: "button",
      purpose: "Removes Morning Mug line from the cart when present.",
    },
    {
      testId: "remove-tote",
      selector: '[data-testid="remove-tote"]',
      area: "cart",
      element: "button",
      purpose: "Removes Market Tote line from the cart when present.",
    },
    {
      testId: "remove-notebook",
      selector: '[data-testid="remove-notebook"]',
      area: "cart",
      element: "button",
      purpose: "Removes Field Notebook line from the cart when present.",
    },
    {
      testId: "cart-count",
      selector: '[data-testid="cart-count"]',
      area: "cart",
      element: "span",
      purpose: 'Displays total number of units in the cart (e.g. "0", "1", "2").',
    },
    {
      testId: "cart-subtotal",
      selector: '[data-testid="cart-subtotal"]',
      area: "cart",
      element: "strong",
      purpose: 'Displays formatted cart subtotal (e.g. "$12.00", "$24.00").',
      knownBehavior: "Currently ignores item quantity and adds each product price only once.",
    },
    {
      testId: "checkout-button",
      selector: '[data-testid="checkout-button"]',
      area: "cart",
      element: "button",
      purpose: 'Displays demo checkout message "Checkout is ready for this demo order." when cart is non-empty.',
    },
    {
      testId: "login-message",
      selector: "#login-message",
      area: "login",
      element: "p",
      purpose: "Feedback element displaying sign-in status message.",
    },
    {
      testId: "checkout-message",
      selector: "#checkout-message",
      area: "cart",
      element: "p",
      purpose: "Feedback element displaying demo checkout status message.",
    },
  ],
};

export function formatCatalogContext() {
  const lines = [
    `Application: ${DEMO_APP_CATALOG.appName} (route: ${DEMO_APP_CATALOG.basePath})`,
    DEMO_APP_CATALOG.description,
    "Products: " +
      DEMO_APP_CATALOG.products.map((p) => `${p.name} (${p.formattedPrice})`).join(", "),
    "Grounded selectors:",
  ];

  for (const item of DEMO_APP_CATALOG.selectors) {
    const suffix = item.knownBehavior ? ` [Note: ${item.knownBehavior}]` : "";
    lines.push(`- ${item.selector} (${item.element}): ${item.purpose}${suffix}`);
  }

  return lines.join("\n");
}
