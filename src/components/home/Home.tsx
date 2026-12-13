import type { CSSProperties } from 'react';
import { useLayoutEffect, useRef, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { camera, children, guestProfilePages, withEnergyBrands, shuffleChildren, brandGraphHeight, childPosition, childRoute, createOverviewPositions, parentPosition, createGraphLayout, nodeVibe } from './homeGraph';
import type { Point, Section } from './homeGraph';
import { chooseHomeName } from './homeNames';
import { useEnergyBrands } from './useEnergyBrands';
import { useGraphMotion } from './useGraphMotion';
import { useGraphHighlight } from './useGraphHighlight';
import { useAuth } from '../../auth/authContext';
import { randomAvatar, randomAvatarAnimation } from '../../auth/avatars';
import '../../auth/Auth.css';
import './Home.css';


function position(point: Point, mobile = point): CSSProperties {
  return { '--node-x': `${point.x}%`, '--node-y': `${point.y}%`, '--mobile-x': `${mobile.x}%`, '--mobile-y': `${mobile.y}%` } as CSSProperties;
}

function appearance(id: string, seed: number, leaf = false): CSSProperties {
  const vibe = nodeVibe(id, seed, leaf);
  return { '--node-width': `${vibe.width}px`, '--node-height': `${vibe.height}px`, '--node-font': vibe.font,
    '--node-tilt': `${vibe.tilt}deg`, '--node-radius': vibe.radius, '--node-accent': vibe.accent,
    '--dot-size': `${vibe.dot}px`, '--arrival-delay': `${vibe.delay}ms` } as CSSProperties;
}

// Module state survives SPA navigation; a page reload creates a fresh composition.
const pageVisit = { homeName: chooseHomeName(), graphSections: createGraphLayout(), vibeSeed: Math.random(),
  mascot: randomAvatar(), animation: randomAvatarAnimation(), mascotSpeed: 1 + Math.random() * 2 };

function Home() {
  const { homeName, graphSections, vibeSeed } = pageVisit;
  const { user, username, loading, signOut } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const profileName = loading ? 'Profile' : user ? username ?? 'Your account' : 'Log in';
  const [params, setParams] = useSearchParams();
  const requestedSection = params.get('section');
  const focused = graphSections.find(section => !section.direct && section.id === (requestedSection === 'energy-drinks' ? 'redbull' : requestedSection));
  const focusedId = focused?.id;
  const brands = useEnergyBrands();
  const graphChildren = useMemo(() => {
    const branches = brands.length ? withEnergyBrands(brands) : children;
    return shuffleChildren({ ...branches, profile: user ? branches.profile : guestProfilePages }, vibeSeed);
  }, [brands, user, vibeSeed]);
  const overview = useMemo(() => ({
    desktop: createOverviewPositions(graphSections, graphChildren, false, vibeSeed),
    mobile: createOverviewPositions(graphSections, graphChildren, true, vibeSeed),
  }), [graphSections, graphChildren, vibeSeed]);
  const graphRef = useRef<HTMLElement>(null);
  const previous = useRef<string>();
  const appearances = useMemo(() => Object.fromEntries([
    ...graphSections.map(section => [section.id, appearance(section.id, vibeSeed)]),
    ...Object.values(graphChildren).flat().map(page => [page.id, appearance(page.id, vibeSeed, true)]),
  ]), [graphSections, graphChildren, vibeSeed]);
  useGraphHighlight(graphRef, focusedId, graphChildren);
  useGraphMotion(graphRef, focusedId, graphChildren, graphSections, vibeSeed, overview);
  const desktopCamera = camera(focused);
  const cameraStyle = {
    '--graph-zoom': desktopCamera.zoom,
    '--camera-x': `${desktopCamera.x}%`, '--camera-y': `${desktopCamera.y}%`,
  } as CSSProperties;

  function select(id?: string) {
    setParams(previousParams => {
      const next = new URLSearchParams(previousParams);
      if (id) next.set('section', id === 'redbull' ? 'energy-drinks' : id); else next.delete('section');
      return next;
    }, { preventScrollReset: true });
  }

  useLayoutEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;
    if (previous.current !== focusedId) {
      const target = focusedId ? graph.querySelector<HTMLElement>('.home-section.is-active :is(a, button)')
        : graph.querySelector<HTMLElement>(`[data-node="${previous.current}"] button`);
      target?.focus({ preventScroll: true });
      previous.current = focusedId;
    }
    if (focusedId === 'redbull' && brandGraphHeight(brands.length) > window.innerHeight) {
      const top = window.scrollY + graph.getBoundingClientRect().top + graph.clientHeight / 2 - window.innerHeight / 2;
      window.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }, [focusedId, brands.length]);

  async function logOut() {
    if (loggingOut || loading || !user) return;
    setLoggingOut(true);
    setAccountError(null);
    try {
      const problem = await signOut();
      if (problem) setAccountError(problem);
      else select();
    } catch {
      setAccountError('Unable to log out. Please try again.');
    } finally {
      setLoggingOut(false);
    }
  }

  function leafPosition(section: Section, index: number, mobile: boolean) {
    const count = graphChildren[section.id].length;
    return focusedId ? childPosition(section, index, mobile, count)
      : overview[mobile ? 'mobile' : 'desktop'][graphChildren[section.id][index].id];
  }

  function edges(mobile: boolean) {
    const line = (id: string, route: Point[], child = false) => <polyline key={id} data-edge={id}
      className={`home-graph-edge${child ? ' home-graph-edge-child' : ''}`} vectorEffect="non-scaling-stroke"
      points={route.map(point => `${point.x},${point.y}`).join(' ')} />;
    return graphSections.flatMap(section => {
      if (focusedId && section.id !== focusedId) return [];
      const pages = graphChildren[section.id] ?? [];
      return [
        line(section.id, [parentPosition(), section]),
        ...pages.map((page, index) => line(page.id, focusedId ? childRoute(section, index, mobile, pages.length) : [section, leafPosition(section, index, mobile)], true)),
      ];
    });
  }

  return <main className="home-page" onKeyDown={event => {
    if (event.key === 'Escape' && focused) { event.preventDefault(); select(); }
  }}>
    <nav ref={graphRef} className={`home-graph${focused ? ' is-focused' : ''}`} aria-label="Explore my pages" style={{ '--branch-height': `${focusedId === 'redbull' ? brandGraphHeight(brands.length) : 0}px` } as CSSProperties}>
      <div className="home-graph-arrival">
      <div className="home-graph-scene" style={cameraStyle}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="home-graph-edges home-edges-desktop" aria-hidden="true" focusable="false">{edges(false)}</svg>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="home-graph-edges home-edges-mobile" aria-hidden="true" focusable="false">{edges(true)}</svg>
        <h1 className={`home-graph-hub${homeName.length > 18 ? ' home-graph-hub-long' : ''}`} data-node="home" style={position(parentPosition())}>
          {focused ? <button className="home-parent-button" type="button" onClick={() => select()} aria-label={`Return to ${homeName}`} title="Return to overview" /> : <span className="home-hub-content"><span className="home-hub-name">{homeName}</span><img className="home-hub-face" src="/media/icon.gif" width={34} height={42} alt="" /></span>}
        </h1>
        {graphSections.map(section => {
          const active = focusedId === section.id;
          const outsideFocus = Boolean(focused) && !active;
          const icon = section.id === 'brodle' ? '/media/brodle/music-notes.png'
            : section.id === 'redbull' ? '/logos/drinks_rater_logo.png' : undefined;
          const label = section.id === 'profile'
            ? <><span className="profile-avatar home-profile-mascot" data-animation={pageVisit.animation} style={{ '--avatar-speed': pageVisit.mascotSpeed } as CSSProperties}><img src={pageVisit.mascot.src} alt="Your random mascot" width={32} height={32} /></span><span className="home-section-name home-profile-name">{active && !user && !loading ? 'Account' : profileName}</span></>
            : section.id === 'mvg'
            ? <img className="home-section-logo" src="/mvg/MVG_bgr.png" width={453} height={361} alt="MVG" />
            : icon
              ? <><img className="home-section-logo home-section-icon" src={icon} width={32} height={32} alt="" /><span className="home-section-name">{section.label}</span></>
              : <><span className="home-graph-dot" aria-hidden="true" /><span>{section.label}</span></>;
          return <div key={section.id} data-node={section.id} data-parent="home" aria-hidden={outsideFocus || undefined}
            className={`home-section${section.direct ? ' home-section-direct' : ''}${active ? ' is-active' : ''}`} style={{ ...position(section), ...appearances[section.id] }}>
            {section.id === 'profile' && !active ? <button className="home-section-button" type="button" tabIndex={outsideFocus ? -1 : undefined}
              title={profileName} aria-label={`Explore ${profileName}`} aria-expanded={false} onClick={() => select('profile')}>{label}</button>
              : section.id === 'mvg' && active ? <a className="home-section-button home-section-link" href="https://github.com/mvg-lol" target="_blank" rel="noopener noreferrer" aria-label="MVG on GitHub">{label}</a>
              : section.id === 'profile' && !user && active ? <button className="home-section-button home-section-link" type="button" aria-label="Return to overview" aria-expanded={true} onClick={() => select()}>{label}</button>
              : active || section.direct ? <Link to={section.to} tabIndex={outsideFocus ? -1 : undefined} className={`home-section-button${active ? ' home-section-link' : ''}`}
                title={section.id === 'profile' ? profileName : undefined} aria-label={section.id === 'profile' ? `Open profile: ${profileName}` : undefined}>
              {label}
            </Link> : <button className="home-section-button" type="button" tabIndex={outsideFocus ? -1 : undefined}
              aria-label={`Explore ${section.label}`} onClick={() => select(section.id)}>
              {label}
            </button>}
          </div>;
        })}
        {graphSections.flatMap(section => (graphChildren[section.id] ?? []).map((page, index) => {
          const active = focusedId === section.id;
          const label = <><span className="home-graph-dot" aria-hidden="true" /><span>{page.label}</span></>;
          return <div key={page.id} className={`home-subpage${active ? ' is-revealed' : ''}`} data-node={page.id} data-parent={section.id} data-brand={section.id === 'redbull' ? true : undefined}
            style={{ ...position(leafPosition(section, index, false), leafPosition(section, index, true)), ...appearances[page.id] }}>
            {active ? page.action === 'logout'
              ? <button type="button" className="home-logout-button" onClick={logOut} disabled={loggingOut || loading}>{loggingOut ? 'Logging out…' : page.label}</button>
              : page.external
              ? <a href={page.to} target="_blank" rel="noopener noreferrer" aria-label={`${page.label} (opens in a new tab)`}>{label}</a>
              : <Link to={page.to} title={page.label}>{label}</Link>
              : <span className="home-subpage-dot" aria-hidden="true" />}
          </div>;
        }))}
      </div>
      </div>
    </nav>
    {accountError && <p className="home-account-error" role="alert">{accountError}</p>}
  </main>;
}

export default Home;
