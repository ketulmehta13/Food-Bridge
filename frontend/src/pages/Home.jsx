import { useEffect } from 'react';
import HomeHeader from './home/HomeHeader.jsx';
import Hero from './home/Hero.jsx';
import ImpactCounters from './home/ImpactCounters.jsx';
import HowItWorks from './home/HowItWorks.jsx';
import Audiences from './home/Audiences.jsx';
import Leaderboard from './home/Leaderboard.jsx';
import TrustSafety from './home/TrustSafety.jsx';
import HomeFooter from './home/HomeFooter.jsx';

// Public landing page (/). Owner: Jay. Each section lives in pages/home/.
const TITLE = 'FoodBridge – Surplus food to people who need it';

export default function Home() {
  useEffect(() => {
    const previous = document.title;
    document.title = TITLE;
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <div className="min-h-screen">
      <HomeHeader />
      <main>
        <Hero />
        <ImpactCounters />
        <HowItWorks />
        <Audiences />
        <Leaderboard />
        <TrustSafety />
      </main>
      <HomeFooter />
    </div>
  );
}
