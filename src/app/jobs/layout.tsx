import { EnglishOnly } from "@/components/EnglishOnly";

// Not translated yet: keep this section in English (LTR) in Persian mode.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <EnglishOnly>{children}</EnglishOnly>;
}
