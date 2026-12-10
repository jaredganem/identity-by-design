import { Link } from "react-router-dom";
import CheckoutButton from "@/components/CheckoutButton";
import type { CheckoutPlan } from "@/lib/checkout";

interface PlanCard {
  heading: string;
  line: string;
  bullets: string[];
  renewal?: string;
  /** Paid plans only. The free card links to /auth instead. */
  plan?: CheckoutPlan;
  buyLabel?: string;
}

const CARDS: PlanCard[] = [
  {
    heading: "Free",
    line: "Hear your own voice tonight.",
    bullets: ["Record affirmations in your own voice", "Guided prompts so you know what to say", "No card needed"],
  },
  {
    heading: "Monthly, $9.99/month",
    line: "The full nightly practice.",
    bullets: [
      "Everything in Free",
      "Save your recordings and sync them across your devices",
      "Mix your voice with rain, ocean waves, forest, fireplace or brown noise",
      "Sleep timer and repeat, so you can listen as you fall asleep",
      "AI help to personalize your script and build your track",
      "Identity Challenge streaks to keep you coming back",
    ],
    renewal: "Renews monthly. Cancel anytime.",
    plan: "monthly",
    buyLabel: "Get Monthly",
  },
  {
    heading: "Annual, $59.99/year",
    line: "The same practice, half the price.",
    bullets: ["Everything in Monthly", "Works out to $5 a month, billed once a year"],
    renewal: "Renews every year. Cancel anytime.",
    plan: "annual",
    buyLabel: "Get Annual",
  },
  {
    heading: "Founders, $149 one time",
    line: "Pay once, no renewals.",
    bullets: ["Everything in Annual", "Every feature we add to the paid plans"],
    plan: "founders",
    buyLabel: "Get Founders",
  },
];

const BUTTON = "w-full py-2.5 rounded-xl bg-primary text-primary-foreground font-display font-bold text-xs uppercase tracking-[0.12em] text-center block";

const Pricing = () => (
  <div className="min-h-screen bg-background text-foreground">
    <div className="max-w-2xl mx-auto px-6 py-16 space-y-8">
      <div className="space-y-2">
        <Link to="/" className="text-sm text-primary hover:underline">← Back to App</Link>
        <h1 className="font-display text-3xl text-foreground">Your new identity, in your own voice.</h1>
        <p className="text-sm text-muted-foreground normal-case tracking-normal">
          Record the man you're becoming. Hear it every day. Start free tonight.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {CARDS.map((card) => (
          <section key={card.heading} className="rounded-2xl border border-border bg-card/80 p-5 flex flex-col gap-3">
            <h2 className="text-lg font-display text-foreground">{card.heading}</h2>
            <p className="text-sm text-foreground/90 normal-case tracking-normal">{card.line}</p>
            <ul className="list-disc pl-5 space-y-1 text-sm text-muted-foreground leading-relaxed normal-case tracking-normal">
              {card.bullets.map((b) => <li key={b}>{b}</li>)}
            </ul>
            {card.renewal && (
              <p className="text-xs text-muted-foreground normal-case tracking-normal">{card.renewal}</p>
            )}
            <div className="mt-auto pt-2">
              {card.plan ? (
                <CheckoutButton plan={card.plan} className={BUTTON}>{card.buyLabel}</CheckoutButton>
              ) : (
                <Link to="/auth" className={BUTTON}>Start free</Link>
              )}
            </div>
          </section>
        ))}
      </div>

      <p className="text-sm text-muted-foreground text-center normal-case tracking-normal">
        Paid plans open soon. Start free tonight, and when you upgrade, your recordings come with you.
      </p>
    </div>
  </div>
);

export default Pricing;
