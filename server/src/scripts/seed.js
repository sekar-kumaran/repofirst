import "dotenv/config";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { connectDatabase, disconnectDatabase } from "../config/db.js";
import User from "../models/User.js";
import Bug from "../models/Bug.js";

const isProduction = process.env.NODE_ENV === "production";
const rawSeedPassword = process.env.SEED_PASSWORD || "";

if (isProduction && !rawSeedPassword) {
  console.error("SEED_PASSWORD must be explicitly set when NODE_ENV=production.");
  process.exit(1);
}

const seedPassword = rawSeedPassword || "ReproFirst!Dev2026";
if (!isProduction && !rawSeedPassword) {
  console.log("Using default development SEED_PASSWORD (set SEED_PASSWORD env var to override).");
}

if (seedPassword.length < 8 || Buffer.byteLength(seedPassword, "utf8") > 72) {
  console.error("SEED_PASSWORD must be 8 characters minimum and at most 72 UTF-8 bytes.");
  process.exit(1);
}

const DEMO_BUGS = [
  {
    title: "Login accepts invalid credentials",
    description:
      "Submitting any non-empty email and password signs the user in instead of rejecting invalid credentials with an authentication error.",
    targetPath: "/",
    expectedResult: "Invalid email/password combinations are rejected with an authentication error message.",
    severity: "critical",
    tags: ["auth", "security", "demo"],
    steps: [
      "Open /",
      "Fill [data-testid=\"login-email\"] with nobody@example.test",
      "Fill [data-testid=\"login-password\"] with wrong-password",
      "Click [data-testid=\"login-submit\"]",
      "Expect an authentication error message instead of welcome banner",
    ],
    structuredSteps: [
      { action: "goto", value: "/", description: "Open the Repro Shop login page" },
      {
        action: "fill",
        selector: "[data-testid=\"login-email\"]",
        value: "nobody@example.test",
        description: "Enter an unknown email address",
      },
      {
        action: "fill",
        selector: "[data-testid=\"login-password\"]",
        value: "wrong-password",
        description: "Enter an invalid password",
      },
      {
        action: "click",
        selector: "[data-testid=\"login-submit\"]",
        description: "Submit the login form",
      },
      {
        action: "expectText",
        selector: "#login-message",
        expected: "Invalid email or password",
        description: "Expect login to reject invalid credentials",
      },
    ],
  },
  {
    title: "Add to cart adds two units",
    description:
      "Clicking the Add to cart button for Mug once adds two units to the cart instead of one unit.",
    targetPath: "/",
    expectedResult: "Cart count and Mug quantity both equal 1 after a single click.",
    severity: "high",
    tags: ["cart", "quantity", "demo"],
    steps: [
      "Open /",
      "Click [data-testid=\"add-mug\"] once",
      "Inspect [data-testid=\"cart-count\"] expecting 1",
    ],
    structuredSteps: [
      { action: "goto", value: "/", description: "Open the Repro Shop catalog" },
      {
        action: "click",
        selector: "[data-testid=\"add-mug\"]",
        description: "Add one Mug to the cart",
      },
      {
        action: "expectText",
        selector: "[data-testid=\"cart-count\"]",
        expected: "1",
        description: "Expect cart item count to be 1",
      },
    ],
  },
  {
    title: "Subtotal ignores item quantity",
    description:
      "The cart subtotal counts each product's price only once regardless of quantity. With two $12 mugs added, subtotal shows $12.00 instead of $24.00.",
    targetPath: "/",
    expectedResult: "Subtotal equals each product price multiplied by its quantity ($24.00 for two $12 mugs).",
    severity: "high",
    tags: ["cart", "pricing", "demo"],
    steps: [
      "Open /",
      "Click [data-testid=\"add-mug\"] once (adds 2 mugs due to cart bug)",
      "Inspect [data-testid=\"cart-subtotal\"] expecting $24.00",
    ],
    structuredSteps: [
      { action: "goto", value: "/", description: "Open the Repro Shop catalog" },
      {
        action: "click",
        selector: "[data-testid=\"add-mug\"]",
        description: "Click Add to cart on Mug",
      },
      {
        action: "expectText",
        selector: "[data-testid=\"cart-subtotal\"]",
        expected: "$24.00",
        description: "Expect subtotal to reflect quantity × price ($24.00)",
      },
    ],
  },
];

async function upsertUser(email, role, passwordHash) {
  let user = await User.findOne({ email });
  if (!user) {
    user = await User.create({ email, passwordHash, role });
    console.log(`Created ${role} user: ${email}`);
  } else {
    console.log(`User already exists: ${email} (${user.role})`);
  }
  return user;
}

async function seed() {
  const mongoUri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/reprofirst";
  await connectDatabase(mongoUri);

  const passwordHash = await bcrypt.hash(seedPassword, 12);
  const reporter = await upsertUser("reporter@reprofirst.local", "reporter", passwordHash);
  await upsertUser("developer@reprofirst.local", "developer", passwordHash);

  let createdBugs = 0;
  let skippedBugs = 0;

  for (const bugData of DEMO_BUGS) {
    const existing = await Bug.findOne({ title: bugData.title, createdBy: reporter._id }).lean();
    if (existing) {
      skippedBugs += 1;
      continue;
    }
    await Bug.create({
      ...bugData,
      status: "New",
      createdBy: reporter._id,
    });
    createdBugs += 1;
  }

  console.log(`Seed complete: ${createdBugs} bugs created, ${skippedBugs} already existed.`);
  await disconnectDatabase();
}

seed().catch(async (error) => {
  console.error("Seed failed:", error.message);
  if (mongoose.connection.readyState !== 0) {
    await disconnectDatabase();
  }
  process.exit(1);
});
