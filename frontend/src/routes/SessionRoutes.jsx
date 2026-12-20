import { useEffect } from 'react'
import { useDispatch } from 'react-redux'
import { Outlet, useMatch } from 'react-router-dom'
import { restoreSession } from '../store/sessionSlice'

export default function SessionRoutes() {
  const dispatch = useDispatch()
  const isLoginPage = Boolean(useMatch('/login'))

  useEffect(() => {
    dispatch(restoreSession())
  }, [dispatch, isLoginPage])

  return <Outlet />
}
