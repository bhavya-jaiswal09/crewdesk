import Navbar from '../components/landing/Navbar'
import Hero from '../components/landing/Hero'
import TaskPreview from '../components/landing/TaskPreview'
import RolesSection from '../components/landing/RolesSection'
import AccountSetup from '../components/landing/AccountSetup'
import Footer from '../components/landing/Footer'

export default function LandingPage() {
  return (
    <div className="landing-page">
      <Navbar />
      <main>
        <Hero />
        <TaskPreview />
        <RolesSection />
        <AccountSetup />
      </main>
      <Footer />
    </div>
  )
}
