import { Link } from 'react-router-dom';
import './Mvg.css';
import { mvgMembers } from './mvgMembers';

function Mvg() {
  return (
    <main className="mvg-page">
      <a className="mvg-logo-link" href="https://github.com/mvg-lol" target="_blank" rel="noopener noreferrer" aria-label="MVG on GitHub">
        <img className="mvg-logo" src="/mvg/MVG_bgr.png" alt="MVG" />
      </a>

      <div className="mvg-divider" />

      <nav className="mvg-members" aria-label="MVG members">
        {mvgMembers.map((member) => (
          member.internal ? (
            <Link className="mvg-member" key={member.name} to={member.href} style={{ color: member.color }}>
              {member.name}
            </Link>
          ) : (
            <a className="mvg-member" key={member.name} href={member.href} style={{ color: member.color }} target="_blank" rel="noopener noreferrer">
              {member.name}
            </a>
          )
        ))}
      </nav>
    </main>
  );
}

export default Mvg;
