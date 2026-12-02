import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import './Home.css';

const pages = [
  { id: 'mvg', label: 'MVG', to: '/mvg', x: 22, y: 28 },
  { id: 'redbull', label: 'Red Bull Rater', to: '/redbull', x: 76, y: 23 },
  { id: 'brodle', label: 'Brodle', to: '/brodle', x: 24, y: 75 },
  { id: 'wildlife', label: 'Crazy Wildlife', to: '/crazy-wildlife', x: 75, y: 78 },
];

function Home() {
  return (
    <main className="home-page">
      <nav className="home-graph" aria-label="Explore my pages">
        <svg className="home-graph-edges" aria-hidden="true" focusable="false">
          {pages.map(page => (
            <line key={page.id} className={`home-graph-edge edge-${page.id}`}
              x1="50%" y1="50%" x2={`${page.x}%`} y2={`${page.y}%`} />
          ))}
        </svg>
        <h1 className="home-graph-hub">mrbrodinha</h1>
        {pages.map(page => (
          <Link key={page.id} to={page.to}
            className={`home-graph-node node-${page.id}`}
            style={{ '--node-x': `${page.x}%`, '--node-y': `${page.y}%` } as CSSProperties}>
            <span className="home-graph-dot" aria-hidden="true" />
            <span className="home-graph-label">{page.label}</span>
          </Link>
        ))}
      </nav>
    </main>
  );
}

export default Home;
