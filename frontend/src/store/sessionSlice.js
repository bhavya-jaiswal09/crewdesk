import { createAsyncThunk, createSlice } from '@reduxjs/toolkit'
import { ROLE_DESTINATIONS } from '../routes/roleDestinations'
import { fetchProfile, logIn, logOut } from '../services/authService'

async function getProfile() {
  const profile = await fetchProfile()
  if (!profile || !Object.hasOwn(ROLE_DESTINATIONS, profile.role))
    throw new Error('Invalid session response')
  return profile
}

export const restoreSession = createAsyncThunk(
  'session/restore',
  async () => {
    try {
      return await getProfile()
    } catch (error) {
      if ([400, 401, 403, 404].includes(error.response?.status)) return null
      throw error
    }
  },
  {
    condition: (options, { getState }) => {
      const { status, signingOut } = getState().session
      return (
        !signingOut &&
        (['idle', 'unavailable'].includes(status) ||
          (options?.recheck && status === 'authenticated'))
      )
    },
  },
)

export function recheckSession(error, dispatch) {
  const { status, data } = error.response ?? {}
  if (
    status === 401 ||
    status === 403 ||
    (status === 400 &&
      /^(please log in|please provide a valid token|jwt expired|jwt malformed|invalid signature|invalid token)$/i.test(
        data?.message,
      )) ||
    (status === 404 && data?.message === 'User not found')
  ) {
    dispatch(restoreSession({ recheck: true }))
  }
}

export const signOut = createAsyncThunk(
  'session/signOut',
  async () => {
    await logOut()
  },
  {
    condition: (_, { getState }) => !getState().session.signingOut,
  },
)

// Keep passwords out of Redux actions and DevTools.
export const signIn = (credentials) => async (dispatch, getState) => {
  if (getState().session.status !== 'guest') return
  dispatch(session.actions.signInStarted())
  try {
    await logIn(credentials)
  } catch (error) {
    const status = error.response?.status
    let message = 'CrewDesk couldn’t sign you in. Try again in a moment.'
    if (status === 403) {
      message =
        'This account or its organization is unavailable. Contact your administrator.'
    } else if (status === 429) {
      message = 'Too many sign-in attempts. Try again in a minute.'
    } else if ([400, 401, 404].includes(status)) {
      message = 'Check your email and password and try again.'
    }
    dispatch(session.actions.signInFailed(message))
    return
  }

  try {
    dispatch(session.actions.signedIn(await getProfile()))
  } catch {
    dispatch(session.actions.sessionUnavailable())
  }
}

const session = createSlice({
  name: 'session',
  initialState: { status: 'idle', profile: null, error: '', signingOut: false },
  reducers: {
    signInStarted(state) {
      state.status = 'signingIn'
      state.error = ''
    },
    signInFailed(state, action) {
      state.status = 'guest'
      state.error = action.payload
    },
    signedIn(state, action) {
      state.status = 'authenticated'
      state.profile = action.payload
    },
    sessionUnavailable(state) {
      state.status = 'unavailable'
    },
  },
  extraReducers(builder) {
    builder
      .addCase(restoreSession.pending, (state) => {
        state.status = 'loading'
        state.error = ''
      })
      .addCase(restoreSession.fulfilled, (state, action) => {
        if (state.status !== 'loading') return
        state.profile = action.payload
        state.status = action.payload ? 'authenticated' : 'guest'
      })
      .addCase(restoreSession.rejected, (state) => {
        if (state.status !== 'loading') return
        state.profile = null
        state.status = 'unavailable'
      })
      .addCase(signOut.pending, (state) => {
        state.signingOut = true
        state.error = ''
      })
      .addCase(signOut.fulfilled, (state) => {
        state.signingOut = false
        state.profile = null
        state.status = 'guest'
      })
      .addCase(signOut.rejected, (state) => {
        state.signingOut = false
        state.error = 'Sign-out failed. Please try again.'
      })
  },
})

export default session.reducer
