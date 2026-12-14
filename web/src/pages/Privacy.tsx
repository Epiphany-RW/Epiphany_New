import type { ReactNode } from "react";
import { Layout, PageHeader } from "@/components/Layout";

function H({ children }: { children: ReactNode }) {
  return <h2 className="mt-10 text-xl font-bold tracking-tight">{children}</h2>;
}
function P({ children }: { children: ReactNode }) {
  return <p className="mt-3 leading-relaxed text-foreground/90">{children}</p>;
}
function UL({ children }: { children: ReactNode }) {
  return <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-foreground/90 marker:text-gold">{children}</ul>;
}

export default function Privacy() {
  return (
    <Layout title="Privacy policy" back>
      <PageHeader title="Privacy policy" subtitle="How Epiphany collects, uses and protects your personal data. Version: December 2026 draft." />
      <article className="container max-w-3xl py-10 md:py-14">
        <p className="leading-relaxed text-muted-foreground">
          This policy is written to follow Rwanda's Law N° 058/2021 on the protection of personal data and privacy.
        </p>

        <H>Who we are</H>
        <P>
          Epiphany is a website for finding events, places and things to buy in Rwanda. It is run by [company name, registration number, address]. Contact us about your data at [contact email].
        </P>

        <H>You can browse without an account</H>
        <P>
          You don't need to sign up to look around. We only ask for personal data when you create an account to register for an event, book a visit or order something, or when you become an operator.
        </P>

        <H>What we collect</H>
        <UL>
          <li><strong>Account:</strong> your name, email and a protected (hashed) password.</li>
          <li><strong>Bookings:</strong> what you registered for, booked or ordered, how many, and any note you add.</li>
          <li><strong>Operators:</strong> business name, phone number, whether you use WhatsApp, an optional MoMo merchant code, and the listings and photos you post.</li>
          <li><strong>Location:</strong> only if you tap "Near me", and only on your device to sort results. We don't store it on our servers.</li>
          <li><strong>Consent:</strong> the date you agreed to this policy and which version.</li>
        </UL>

        <H>Why we use it</H>
        <UL>
          <li>To run your account and show you your bookings.</li>
          <li>To pass your name and booking code to the operator you booked with, so they can serve you.</li>
          <li>To check listings automatically for spam, scams and things we don't allow.</li>
          <li>To keep the site safe and fix problems.</li>
        </UL>
        <P>We do not sell your data, and we don't use it for advertising.</P>

        <H>What we count when you look around</H>
        <P>
          We count views and clicks on listings (for example opening a listing, tapping "Book" or "Get directions") so we can see what's useful and help operators improve. For each one we keep the listing, the time, the kind of device (phone, tablet or computer) and which site sent you, if any. If you're signed in, this activity is linked to your account and Epiphany admins can see it. If you're not, it's linked only to a random number kept in your browser. Operators see totals for their own listings, never who you are. We don't sell this data.
        </P>

        <H>Trip plans</H>
        <P>
          A trip plan made while signed out stays in your browser. When you sign in you can save it to your account. If you share your plan, anyone with the link can see the listings and days on it, but not your bookings or booking codes. You can stop sharing at any time.
        </P>

        <H>Payments</H>
        <P>Epiphany never takes or holds your money. You pay operators directly, for example with MoMo. Your mobile money details stay with your provider.</P>

        <H>Who else sees it</H>
        <UL>
          <li>The operator you book with sees your name, booking code and any note.</li>
          <li>Service providers that host the site and run the automatic listing check process data for us under contract: [hosting provider, AI provider, where data is stored].</li>
          <li>Authorities, only when Rwandan law requires it.</li>
        </UL>

        <H>How long we keep it</H>
        <P>Account data until you delete your account. Bookings for [period] after the event or visit. Rejected listings for [period].</P>

        <H>Your rights</H>
        <P>
          You can ask to see, correct, move or delete your personal data, and you can withdraw consent at any time by deleting your account. Email [contact email]. If you're unhappy with our answer you can complain to Rwanda's National Cyber Security Authority (NCSA), which supervises personal data protection.
        </P>

        <H>Changes</H>
        <P>If we change this policy in a way that matters, we'll ask you to agree again before you continue using your account.</P>
      </article>
    </Layout>
  );
}
