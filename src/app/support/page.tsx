import type { Metadata } from "next";
import Link from "@/i18n/Link";
import {
  ArrowRight,
  HelpCircle,
  Image as ImageIcon,
  Mail,
  MessageSquare,
  Package,
  ShieldCheck,
  Truck,
  Type,
  UserCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("info");
  return {
    title: t.support.metaTitle,
    description: t.support.metaDescription,
    alternates: sectionAlternates("info", requestLocale, "/support"),
    openGraph: sectionCard("info", requestLocale, "/support", t.support.metaTitle, t.support.metaDescription),
  };
}

// One icon per question, in the order of the dictionary's list.
const TOPIC_ICONS = [Type, ImageIcon, HelpCircle, UserCheck, Package, Truck, ShieldCheck];

export default async function SupportPage() {
  const { t } = await getSectionDictionary("info");
  const s = t.support;
  const supportTopics = s.topics.map((topic, index) => ({
    title: topic.title,
    desc: topic.body,
    icon: TOPIC_ICONS[index] ?? HelpCircle,
  }));

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-20 md:py-28">
        <div className="text-center max-w-3xl mx-auto mb-20">
          <Badge variant="seal" className="mb-6 gap-1.5">
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            {s.badge}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {s.title}
          </h1>
          <p className="font-headline-sm text-headline-sm text-secondary italic mb-6">
            {s.lead}
          </p>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            {s.intro}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl mx-auto mb-20">
          <Card className="p-8 md:p-10 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-full bg-secondary/10 text-secondary flex items-center justify-center mb-6">
                <MessageSquare className="w-6 h-6" aria-hidden="true" />
              </div>
              <h2 className="font-headline-sm text-headline-sm text-primary mb-3">
                {s.processTitle}
              </h2>
              <p className="font-body-md text-sm text-on-surface-variant mb-8">
                {s.processBody}
              </p>
            </div>
            <Link
              href="/custom"
              className="inline-flex items-center gap-2 font-label-caps text-label-caps uppercase text-primary hover:text-secondary transition-colors motion-reduce:transition-none"
            >
              {s.processLink}{" "}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </Card>

          <Card className="p-8 md:p-10 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-full bg-secondary/10 text-secondary flex items-center justify-center mb-6">
                <Mail className="w-6 h-6" aria-hidden="true" />
              </div>
              <h2 className="font-headline-sm text-headline-sm text-primary mb-3">
                {s.contactTitle}
              </h2>
              <p className="font-body-md text-sm text-on-surface-variant mb-8">
                {s.contactBody}
              </p>
            </div>
            <a
              href="mailto:support@thibut.com"
              className="inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none w-fit"
            >
              {s.contactButton}{" "}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
          </Card>
        </div>

        <div className="max-w-4xl mx-auto">
          <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-8 text-center">
            {s.commonTitle}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {supportTopics.map((topic) => {
              const Icon = topic.icon;
              return (
                <Card
                  key={topic.title}
                  className="p-6 flex items-start gap-4"
                >
                  <div className="w-10 h-10 rounded-full bg-surface-container-low border border-surface-variant flex items-center justify-center text-secondary shrink-0 mt-0.5">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="font-headline-sm text-base text-primary mb-1">
                      {topic.title}
                    </h3>
                    <p className="font-body-md text-xs text-on-surface-variant leading-relaxed">
                      {topic.desc}
                    </p>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      </div>
    </main>
  );
}
