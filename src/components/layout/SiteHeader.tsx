import { Link, useLocation } from 'react-router-dom';
import AccountControls from '../../auth/AccountControls';
import { useAuth } from '../../auth/authContext';
import BrodleSiteHeader from '../brodle/components/BrodleSiteHeader';
import type { BrodleSiteHeaderProps } from '../brodle/components/BrodleSiteHeader';

export default function SiteHeader({ home, light, brodle, brodleMenu }: { home: boolean; light: boolean; brodle: boolean; brodleMenu: BrodleSiteHeaderProps }) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const energy = /^\/(?:energy-drinks|redbull)(?:\/|$)/.test(pathname);
  if (brodle) return <BrodleSiteHeader {...brodleMenu} />;
  return <header className={'site-header' + (energy ? ' site-header-branded' : '')}>
    <div className="site-header-inner">
      {!home && <Link to="/" className="site-home-link"><span aria-hidden="true">←</span>MrBrodinha</Link>}
      {energy && <div className="site-page-brand">
        <Link to="/energy-drinks" aria-label="Energy Drink Rater home"><span className="site-brand-mark"><img className="site-brand-icon" src="/logos/drinks_rater_logo.png" alt="" width={410} height={410} /></span><span>Energy Drink Rater</span></Link>
        <p>Explore every flavour and compare community reviews.</p>
      </div>}
      {!home && (pathname !== '/account' || !user) && <AccountControls theme={light ? 'light' : 'dark'} />}
    </div>
  </header>;
}
