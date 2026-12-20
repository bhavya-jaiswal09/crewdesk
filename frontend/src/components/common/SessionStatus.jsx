import { useDispatch } from 'react-redux'
import { restoreSession } from '../../store/sessionSlice'

export default function SessionStatus({ status }) {
  const dispatch = useDispatch()
  if (status !== 'unavailable')
    return <p role="status">Checking your session…</p>
  return (
    <>
      <p role="alert">
        CrewDesk couldn’t check your session. Try again in a moment.
      </p>
      <button
        className="action primary mt-4"
        type="button"
        onClick={() => dispatch(restoreSession())}
      >
        Try again
      </button>
    </>
  )
}
