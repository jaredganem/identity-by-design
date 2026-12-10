import { Link } from "react-router-dom";
import LegalDocument from "@/components/LegalDocument";
import source from "@/content/privacy.md?raw";

const Privacy = () => (
  <div className="min-h-screen bg-background text-foreground">
    <div className="max-w-2xl mx-auto px-6 py-16 space-y-8">
      <Link to="/" className="text-sm text-primary hover:underline">← Back to App</Link>
      <LegalDocument source={source} />
    </div>
  </div>
);

export default Privacy;
