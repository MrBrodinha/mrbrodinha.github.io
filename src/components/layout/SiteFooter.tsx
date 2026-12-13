import MusicCredits from '../brodle/components/MusicCredits';

export default function SiteFooter({ brodle, home = false }: { brodle: boolean; home?: boolean }) {
  if (!brodle && !home) return null;
  return <footer className="site-footer">
    <div className="site-footer-inner">
      {brodle && <MusicCredits />}
      <p className="site-music-credits"><a href="https://www.flaticon.com/free-icons/music" title="music icons" target="_blank" rel="noopener noreferrer">Music icons created by Magnific - Flaticon</a></p>
    </div>
  </footer>;
}
