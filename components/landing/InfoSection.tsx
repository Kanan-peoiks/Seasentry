"use client";

import type { ReactNode } from "react";
import { ArrowUpRight, Mail } from "lucide-react";
import styles from "./landing.module.css";
import RevealHeading from "./RevealHeading";
import { useReveal } from "./useReveal";

// lucide-react 1.x no longer ships brand icons, so these two are inline.
function LinkedInIcon() {
  return (
    <svg width="25" height="25" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
    </svg>
  );
}

const copy = {
  en: { title: "Get in touch with SeaSentry.", body: "Questions, partnerships or press — reach out, or follow our progress as we build.", email: "Email", newTab: "(opens in a new tab)" },
  az: { title: "SeaSentry ilə əlaqə saxlayın.", body: "Suallar, əməkdaşlıq və ya media sorğuları üçün bizə yazın, ya da inkişafımızı izləyin.", email: "E-poçt", newTab: "(yeni tabda açılır)" },
};

type Contact = { label: string; value: string; href: string; icon: ReactNode; external: boolean };

export default function InfoSection({ lang }: { lang: "en" | "az" }) {
  const c = copy[lang];
  const listRef = useReveal<HTMLUListElement>();
  const contacts: Contact[] = [
    { label: c.email, value: "info@seasentry.space", href: "mailto:info@seasentry.space", icon: <Mail size={25} strokeWidth={1.5} aria-hidden="true" />, external: false },
    { label: "LinkedIn", value: "linkedin.com/company/seasentry.space", href: "https://www.linkedin.com/company/seasentry.space", icon: <LinkedInIcon />, external: true },
    { label: "Instagram", value: "@seasentry.space", href: "https://www.instagram.com/seasentry.space/", icon: <InstagramIcon />, external: true },
  ];

  return (
    <section id="contact" className={`${styles.section} ${styles.info}`}>
      <div className={styles.sectionHeading}><RevealHeading text={c.title} /><p>{c.body}</p></div>
      <ul ref={listRef} className={`${styles.contacts} ${styles.stagger}`}>
        {contacts.map((item) => (
          <li key={item.label}>
            <a href={item.href} {...(item.external ? { target: "_blank", rel: "noreferrer" } : {})}>
              <div className={styles.stepTop}>{item.icon}<ArrowUpRight size={18} aria-hidden="true" className={styles.contactArrow} /></div>
              <h3>{item.label}</h3>
              <p>{item.value}{item.external && <span className="sr-only"> {c.newTab}</span>}</p>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
