import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Brand } from "../components/Layout";

const CONTENT = {
  privacy: {
    title: "Privacy policy",
    updated: "Last updated: December 2026",
    sections: [
      {
        heading: "What we collect",
        body: "Account details (name, email, phone), delivery addresses and order contents, courier telemetry while a delivery is active, proof-of-delivery verification events, and operational audit logs. Payment card data is never handled by Zippy: when online payments are enabled the payment provider processes it directly.",
      },
      {
        heading: "Why we process it",
        body: "To validate and deliver orders, compute delivery estimates, verify handoffs, provide customer support, keep financial records and protect the platform against abuse. Analytics shown to operators are aggregated from persisted delivery records.",
      },
      {
        heading: "Location and telemetry",
        body: "Courier location is collected only while a delivery is in progress, with explicit browser permission, or from a registered device key. Telemetry rows have a configurable retention window (30 days by default). Simulated readings used in demonstrations are labelled as simulated.",
      },
      {
        heading: "Who can see what",
        body: "Customers see their own orders. Couriers see only their assigned deliveries. Dispatchers and operations managers see operational data for the network. Administrators can manage accounts and configuration. Permissions are enforced by the API, not only by the interface.",
      },
      {
        heading: "Retention and your choices",
        body: "Order and audit records are retained for operational and accounting needs. Telemetry is purged on a schedule. You can request correction or deletion of your account data by contacting the operator of this deployment.",
      },
      {
        heading: "Contact",
        body: "Privacy questions can be sent through the contact form on the home page. This pilot deployment does not claim any certification or regulatory approval.",
      },
    ],
  },
  terms: {
    title: "Terms of service",
    updated: "Last updated: December 2026",
    sections: [
      {
        heading: "Pilot service",
        body: "This Zippy deployment is a pilot. Delivery availability, zones, pricing and estimated times may change without notice. Estimates are model outputs, not guarantees, and are explicitly labelled where they are evaluated on synthetic data.",
      },
      {
        heading: "Accounts and acceptable use",
        body: "You are responsible for keeping credentials secure and for activity under your account. Do not attempt to bypass access controls, replay delivery passes, submit false telemetry or interfere with other users. Automated abuse protections may throttle or block requests.",
      },
      {
        heading: "Orders and payment",
        body: "Prices, taxes and delivery fees are computed by the server at order creation and shown before checkout. Cash on delivery is available by default. When online payment is enabled, an order is marked paid only after the payment provider's signed webhook is verified.",
      },
      {
        heading: "Proof of delivery",
        body: "Completion requires a valid, unexpired, single-use delivery pass presented at the doorstep. A verified handoff records the timestamp and the courier who performed verification.",
      },
      {
        heading: "Liability",
        body: "The service is provided on an as-is basis for evaluation and pilot use. Nothing here creates a warranty, service-level agreement or commitment of uptime unless agreed separately in writing.",
      },
      {
        heading: "Contact",
        body: "Questions about these terms can be sent through the contact form on the home page.",
      },
    ],
  },
};

export default function Legal({ doc = "privacy" }) {
  const content = CONTENT[doc] || CONTENT.privacy;
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-[900px] items-center justify-between px-4 sm:px-6">
          <Brand compact />
          <Link to="/" className="btn btn-ghost btn-sm">
            <ArrowLeft size={13} /> Back to site
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-[760px] px-4 py-10 sm:px-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">Legal</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-ink">{content.title}</h1>
        <p className="mt-1 text-[11.5px] text-muted">{content.updated}</p>
        <div className="mt-8 space-y-6">
          {content.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="font-display text-[16px] font-semibold text-ink">{section.heading}</h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{section.body}</p>
            </section>
          ))}
        </div>
        <div className="mt-10 flex gap-4 border-t border-line pt-4 text-[11.5px] text-muted">
          <Link to="/privacy" className="hover:text-ink">
            Privacy policy
          </Link>
          <Link to="/terms" className="hover:text-ink">
            Terms of service
          </Link>
          <Link to="/" className="hover:text-ink">
            Home
          </Link>
        </div>
      </main>
    </div>
  );
}
