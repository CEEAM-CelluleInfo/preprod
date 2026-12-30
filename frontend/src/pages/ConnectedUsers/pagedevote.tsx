import Header from "@/components/layout/HeaderConnected";
import Footer from "@/components/layout/Footer";
import VotePage from "@/components/vote/vote";

const VotePageWrapper = () => {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />
      
      {/* ph-no-capture : aucune capture PostHog dans la zone de vote (modales comprises, rendues ici). */}
      <main className="flex-1 ph-no-capture">
        <VotePage />
      </main>
      
      <Footer />
    </div>
  );
};

export default VotePageWrapper;
