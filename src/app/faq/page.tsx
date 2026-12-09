import { PolicyPageLayout } from "@/components/layout/policy-page-layout"
import { Accordion, AccordionItem, AccordionTrigger, AccordionPanel } from "@/components/ui/accordion"
import { JsonLd } from "@/components/seo/json-ld"
import { getFaqItems } from "@/lib/api/policy"
import { buildFaqPageJsonLd } from "@/lib/seo/structured-data"

export const metadata = {
  title: "FAQ",
  description: "Pertanyaan yang sering diajukan seputar belanja di HNS IT Center.",
}

export default async function FaqPage() {
  const faqItems = await getFaqItems()

  return (
    <PolicyPageLayout title="Pertanyaan yang Sering Diajukan (FAQ)" breadcrumbLabel="FAQ">
      {/* Dari daftar yang sama dengan akordeon di bawah: Google mensyaratkan isi
          markup FAQ sama dengan yang terlihat. Tidak dipasang kalau FAQ kosong. */}
      {faqItems.length > 0 && <JsonLd data={buildFaqPageJsonLd(faqItems)} />}
      <Accordion className="not-prose">
        {faqItems.map((item, index) => (
          <AccordionItem key={index} value={String(index)}>
            <AccordionTrigger className="text-base">{item.question}</AccordionTrigger>
            <AccordionPanel className="text-muted-foreground">{item.answer}</AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>
    </PolicyPageLayout>
  )
}
