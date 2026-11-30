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

export const metadata: Metadata = {
  title: "Support & Help Center",
  description:
    "Help with Thi Bút orders: photos, verses, proofs, order status, shipping and business orders.",
};

export default function SupportPage() {
  const supportTopics = [
    {
      title: "Buy Now, Personalized and Custom",
      icon: Type,
      desc: "Buy Now ships a design as shown. Personalized puts your photo into a ready design. Custom is designed for you and quoted first.",
    },
    {
      title: "Your Photos",
      icon: ImageIcon,
      desc: "Send JPEG, PNG or WebP files up to 4 MB each. The sharper and better lit the photo, the better the finished piece.",
    },
    {
      title: "Verses & Wording",
      icon: HelpCircle,
      desc: "Choose a verse from the Verse Library or send your own words. We check Vietnamese spelling and tone marks with you on the proof.",
    },
    {
      title: "Proofs & Approval",
      icon: UserCheck,
      desc: "For Personalized and Custom orders you see the design before we make it. Nothing is cast until you approve it.",
    },
    {
      title: "Order Status",
      icon: Package,
      desc: "Each custom order has a private link, sent by email, that shows where your design and your order stand.",
    },
    {
      title: "Shipping",
      icon: Truck,
      desc: "Every piece is made to order. Shipping cost is shown at checkout before you pay. Email us if you need a piece by a certain date.",
    },
    {
      title: "Business Orders",
      icon: ShieldCheck,
      desc: "Recognition pieces and gifts in quantity, with your logo and wording. See Business Partners or email us for a quote.",
    },
  ];

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop py-20 md:py-28">
        <div className="text-center max-w-3xl mx-auto mb-20">
          <Badge variant="seal" className="mb-6 gap-1.5">
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            Help &amp; Assistance
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            Support
          </h1>
          <p className="font-headline-sm text-headline-sm text-secondary italic mb-6">
            Need help with your Thi Bút?
          </p>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            Questions about photos, wording, proofs or an order in progress? Start here, or email us.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl mx-auto mb-20">
          <Card className="p-8 md:p-10 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-full bg-secondary/10 text-secondary flex items-center justify-center mb-6">
                <MessageSquare className="w-6 h-6" aria-hidden="true" />
              </div>
              <h2 className="font-headline-sm text-headline-sm text-primary mb-3">
                How Custom Orders Work
              </h2>
              <p className="font-body-md text-sm text-on-surface-variant mb-8">
                See the six steps from sending your photos to approval and shipping, with sizes and prices.
              </p>
            </div>
            <Link
              href="/custom"
              className="inline-flex items-center gap-2 font-label-caps text-label-caps uppercase text-primary hover:text-secondary transition-colors motion-reduce:transition-none"
            >
              See the Process{" "}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </Card>

          <Card className="p-8 md:p-10 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-full bg-secondary/10 text-secondary flex items-center justify-center mb-6">
                <Mail className="w-6 h-6" aria-hidden="true" />
              </div>
              <h2 className="font-headline-sm text-headline-sm text-primary mb-3">
                Contact Support
              </h2>
              <p className="font-body-md text-sm text-on-surface-variant mb-8">
                Email us about an order, a design or a date you need a piece by. Include your order link if you have one.
              </p>
            </div>
            <a
              href="mailto:support@thibut.com"
              className="inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-6 py-3.5 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none w-fit"
            >
              Contact Thi Bút Support{" "}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
          </Card>
        </div>

        <div className="max-w-4xl mx-auto">
          <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-8 text-center">
            Common Questions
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
