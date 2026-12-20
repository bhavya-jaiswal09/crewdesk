import { ArrowDown, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import studioTable from '../../assets/studio-table.jpg'

export default function Hero() {
  return (
    <section className="wrap editorial-hero">
      <div className="hero-story">
        <p className="section-label">Team and task management</p>
        <h1>
          See the work.
          <br />
          <span>Know who’s on it.</span>
        </h1>
        <p className="editorial-lead">
          CrewDesk gives organizations one place to set up teams, assign work,
          and see what’s moved forward.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Link className="action primary" to="/signup">
            Get workspace access <ArrowRight size={16} />
          </Link>
          <a className="action secondary" href="#workspace">
            Explore the workspace <ArrowDown size={16} />
          </a>
        </div>
      </div>
      <figure className="hero-photo relative min-w-0" aria-hidden="true">
        <img
          className="h-auto w-full object-cover"
          src={studioTable}
          alt=""
          width="1536"
          height="1024"
        />
        <span className="photo-detail" />
      </figure>
    </section>
  )
}
