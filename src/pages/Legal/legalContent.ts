export type LegalSection = { heading: string; text?: string[]; points?: string[] };
export type LegalDoc = { title: string; intro: string; sections: LegalSection[] };

export const LAST_UPDATED = "10 December 2026";
export const SUPPORT_EMAIL = "support@finedgealgo.com";

export const PRIVACY: LegalDoc = {
  title: "Privacy Policy",
  intro:
    "This policy explains what information FinEdgeAlgo collects when you use our website and platform, why we collect it and the choices you have.",
  sections: [
    {
      heading: "Information we collect",
      points: [
        "Account details: your name, mobile number, email address, password and referral code, if you enter one.",
        "Broker and exchange connection details: user ID, API key, API secret, access tokens and similar details you provide to connect your account.",
        "Trading data: strategies, settings, backtests, orders, positions and profit and loss records.",
        "Payment records: the plan or credits you buy and the transaction reference. Payments are handled by our payment partner.",
        "Telegram username, if you choose to link Telegram for alerts.",
        "Technical data: such as IP address, browser type and activity logs.",
      ],
    },
    {
      heading: "How we use your information",
      points: [
        "To create your account and sign you in.",
        "To run your backtests, forward tests and live strategies.",
        "To send orders to your broker or exchange according to the rules you set.",
        "To process payments and manage your credits.",
        "To send alerts, service messages and support replies.",
        "To keep the platform secure, find errors and prevent misuse.",
        "To meet legal and regulatory requirements.",
      ],
    },
    {
      heading: "When we share information",
      text: ["We do not sell your personal information. We share it only as needed with:"],
      points: [
        "Your broker or exchange, to place and track your orders.",
        "Service providers such as payment, hosting and messaging services.",
        "Government or regulatory authorities, when the law requires it.",
      ],
    },
    {
      heading: "Browser storage",
      text: [
        "We use your browser's local storage to keep you signed in and to remember preferences such as the theme. Clearing it will sign you out. Third-party services we load, such as web fonts, may receive your IP address.",
      ],
    },
    {
      heading: "Security",
      text: [
        "We take reasonable steps to protect your information. No online system is completely secure, so keep your password and API keys private and tell us quickly if you suspect misuse. You can revoke API access from your broker or exchange at any time.",
      ],
    },
    {
      heading: "How long we keep information",
      text: [
        "We keep your information while your account is active and afterwards only as long as needed for legal, tax, security or dispute purposes.",
      ],
    },
    {
      heading: "Your choices and rights",
      text: [
        "Subject to applicable law, including India's Digital Personal Data Protection Act, 2023, you can ask to see, correct or delete your personal information, withdraw your consent or raise a complaint. Withdrawing consent may stop some features from working. Write to us using the email below.",
      ],
    },
    { heading: "Children", text: ["FinEdgeAlgo is only for people aged 18 or above."] },
    {
      heading: "Changes to this policy",
      text: ["We may update this policy. The latest version and its date will always be on this page."],
    },
  ],
};

export const TERMS: LegalDoc = {
  title: "Terms of Service",
  intro: "By creating an account or using FinEdgeAlgo, you agree to these terms.",
  sections: [
    {
      heading: "What we provide",
      text: [
        "FinEdgeAlgo is software to create, backtest, forward test and automate rule-based trading strategies. We are not a stock broker or an exchange. We do not provide investment advice or promise any return.",
      ],
    },
    {
      heading: "Your responsibilities",
      points: [
        "You must be at least 18 and give correct information.",
        "Keep your password and API keys safe. You are responsible for activity on your account.",
        "You choose every strategy and setting, and you are responsible for the resulting trades.",
        "Follow the laws, exchange rules and broker terms that apply to you.",
        "Do not misuse, copy, reverse engineer or disrupt the platform.",
      ],
    },
    {
      heading: "Trading risk",
      text: [
        "Trading can cause loss of your money. Backtest and forward test results are hypothetical. A stop loss or trailing stop loss cannot guarantee the exit price. Crypto products are unregulated and can be highly risky.",
      ],
    },
    {
      heading: "Service availability",
      text: [
        "Orders and alerts can be delayed or fail because of internet, data feed, broker, exchange or software problems. Check your open positions with your broker or exchange regularly. We do not promise uninterrupted or error-free service.",
      ],
    },
    {
      heading: "Limitation of liability",
      text: [
        "To the extent permitted by law, FinEdgeAlgo is not liable for trading losses, lost profits or indirect damages arising from the use of the platform.",
      ],
    },
    {
      heading: "Suspension and changes",
      text: [
        "We may suspend an account that breaks these terms. We may change features, plans or these terms, and the latest version will be on this page.",
      ],
    },
    { heading: "Governing law", text: ["These terms are governed by the laws of India."] },
  ],
};

export const REFUND: LegalDoc = {
  title: "Refund Policy",
  intro: "This policy applies to plans and credits bought on FinEdgeAlgo.",
  sections: [
    {
      heading: "Used credits and plans",
      text: ["Credits that have been used, and plans that have been activated, are not refundable. Trading losses are never refunded."],
    },
    {
      heading: "When you can get a refund",
      points: [
        "You were charged more than once for the same purchase.",
        "Money was debited but the credits or plan were not added to your account.",
      ],
    },
    {
      heading: "How to ask",
      text: [
        "Email us within 7 days of the payment with your registered mobile number and the transaction reference. Approved refunds go back to the original payment method. The time taken depends on your bank or payment provider.",
      ],
    },
  ],
};
