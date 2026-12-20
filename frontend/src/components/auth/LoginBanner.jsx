import Brand from '../common/Brand'
import loginPhoto from '../../assets/login-page.jpg'

export default function LoginBanner() {
  return (
    <aside className="auth-aside login-aside grid items-start justify-between bg-brand-navy text-brand-cream">
      <Brand />
      <div className="login-aside-story min-w-0 self-center">
        <img className="w-full object-cover" src={loginPhoto} alt="" />
        <p className="login-aside-title">
          Good work takes <em>a crew.</em>
        </p>
        <p className="login-aside-description">
          See who’s working on what and keep track of progress across your team.
        </p>
      </div>
    </aside>
  )
}
