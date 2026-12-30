
import { useEffect, useState } from 'react'
import './App.css'
import 'leaflet/dist/leaflet.css'

import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap
} from 'react-leaflet'

import L from 'leaflet'
import { auth, googleProvider, db } from './firebase'

import {
  signInWithPopup,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  signOut
} from 'firebase/auth'

import {
  doc,
  getDoc,
  onSnapshot,
  collection,
  query,
  orderBy,
  limit
} from 'firebase/firestore'

// =====================================
// DATE AND LOCATION HELPERS
// =====================================

const timestampToMillis = (timestamp) => {
  if (!timestamp) return null

  if (typeof timestamp.toMillis === 'function') {
    return timestamp.toMillis()
  }

  if (typeof timestamp.toDate === 'function') {
    return timestamp.toDate().getTime()
  }

  if (typeof timestamp === 'number') {
    return timestamp < 100000000000
      ? timestamp * 1000
      : timestamp
  }

  if (typeof timestamp === 'string') {
    const parsed = Date.parse(timestamp)
    return Number.isNaN(parsed) ? null : parsed
  }

  if (timestamp instanceof Date) {
    return timestamp.getTime()
  }

  if (typeof timestamp.seconds === 'number') {
    return timestamp.seconds * 1000 +
      Math.floor((timestamp.nanoseconds || 0) / 1000000)
  }

  return null
}

const formatTimestamp = (timestamp, options) => {
  const millis = timestampToMillis(timestamp)

  if (millis === null) return 'Time unavailable'

  return new Intl.DateTimeFormat(undefined, options)
    .format(new Date(millis))
}

const validCoordinate = (value) =>
  value !== null &&
  value !== undefined &&
  Number.isFinite(Number(value))

const formatAccuracy = (value) => {
  const accuracy = Number(value)

  return Number.isFinite(accuracy) && accuracy >= 0
    ? `±${accuracy.toFixed(1)} m`
    : 'Accuracy unavailable'
}

const accuracyLabel = (value) => {
  const accuracy = Number(value)

  if (!Number.isFinite(accuracy) || accuracy < 0) {
    return 'Unknown'
  }

  if (accuracy <= 20) return 'Good'
  if (accuracy <= 100) return 'Moderate'

  return 'Poor'
}

// =====================================
// MAP COMPONENTS
// =====================================

const FitMapPoints = ({ points }) => {
  const map = useMap()

  useEffect(() => {
    if (points.length === 0) return

    if (points.length === 1) {
      map.setView(points[0], 15)
      return
    }

    map.fitBounds(points, {
      padding: [35, 35],
      maxZoom: 16
    })
  }, [map, points])

  return null
}

const createMarkerIcon = (selected = false) =>
  L.divIcon({
    className: 'smartguard-map-marker-wrap',
    html: `<span class="smartguard-map-marker${selected ? ' selected' : ''}"></span>`,
    iconSize: selected ? [24, 24] : [18, 18],
    iconAnchor: selected ? [12, 12] : [9, 9]
  })

// =====================================
// FIREBASE AUTH ERROR MESSAGES
// =====================================

const getAuthErrorMessage = (error) => {
  switch (error?.code) {
    case 'auth/unauthorized-domain':
      return 'This website domain is not authorized in Firebase Authentication. Check Authorized domains.'

    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled. Enable Google in Firebase Authentication → Sign-in method.'

    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.'

    case 'auth/popup-blocked':
      return 'The browser blocked the Google sign-in popup. Allow popups or open SmartGuard in Chrome.'

    case 'auth/popup-closed-by-user':
      return 'Google sign-in was closed before completion. Please try again.'

    case 'auth/cancelled-popup-request':
      return 'A Google sign-in request is already running. Please try again.'

    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Please wait and try again.'

    case 'auth/invalid-api-key':
      return 'The Firebase API key is invalid. Check src/firebase.js.'

    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using another sign-in method.'

    default:
      return error?.message || 'Google sign-in failed. Please try again.'
  }
}

// =====================================
// MAIN APP
// =====================================

function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loginError, setLoginError] = useState('')
  const [deviceId, setDeviceId] = useState(null)
  const [location, setLocation] = useState(null)
  const [deviceHealth, setDeviceHealth] = useState(null)
  const [history, setHistory] = useState([])

  const [dashboardStatus, setDashboardStatus] =
    useState('Checking device...')

  const [historyFilter, setHistoryFilter] = useState('all')
  const [selectedHistoryId, setSelectedHistoryId] = useState(null)
  const [clockNow, setClockNow] = useState(Date.now())

  // =====================================
  // REFRESH STATUS EVERY 15 SECONDS
  // =====================================

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockNow(Date.now())
    }, 15000)

    return () => window.clearInterval(timer)
  }, [])

  // =====================================
  // FIREBASE AUTH STATE
  // =====================================

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (currentUser) => {
        console.log(
          'SmartGuard authentication state:',
          currentUser ? currentUser.email : 'No signed-in user'
        )

        setUser(currentUser)
        setLoading(false)
      },
      (error) => {
        console.error('Authentication state error:', error)
        setLoginError(getAuthErrorMessage(error))
        setLoading(false)
      }
    )

    return () => unsubscribe()
  }, [])

  // =====================================
  // GOOGLE LOGIN - POPUP AUTHENTICATION
  // =====================================

  const handleGoogleLogin = async () => {
    try {
      setLoginError('')

      await setPersistence(auth, browserLocalPersistence)

      googleProvider.setCustomParameters({
        prompt: 'select_account'
      })

      const result = await signInWithPopup(
        auth,
        googleProvider
      )

      if (result?.user) {
        console.log(
          'SmartGuard Google login successful:',
          result.user.email
        )

        setUser(result.user)
        setLoginError('')
      }

    } catch (error) {
      console.error(
        'SmartGuard Google login failed:',
        error
      )

      setLoginError(getAuthErrorMessage(error))
    }
  }

  // =====================================
  // LOGOUT
  // =====================================

  const handleLogout = async () => {
    try {
      await signOut(auth)

      setLocation(null)
      setDeviceHealth(null)
      setHistory([])
      setDeviceId(null)
      setSelectedHistoryId(null)
      setDashboardStatus('Checking device...')
      setLoginError('')

    } catch (error) {
      console.error('Logout failed:', error)
      setLoginError(getAuthErrorMessage(error))
    }
  }

  // =====================================
  // LOAD DEVICE, LOCATION, HEALTH
  // AND LOCATION HISTORY
  // =====================================

  useEffect(() => {
    if (!user) return

    let unsubscribeLocation = null
    let unsubscribeHistory = null
    let unsubscribeHealth = null
    let active = true

    const loadDevice = async () => {
      try {
        setDashboardStatus('Connecting to your device...')

        const userRef = doc(db, 'users', user.uid)
        const userSnapshot = await getDoc(userRef)

        if (!active) return

        if (
          !userSnapshot.exists() ||
          !userSnapshot.data().deviceId
        ) {
          setDeviceId(null)
          setLocation(null)
          setDeviceHealth(null)
          setHistory([])

          setDashboardStatus(
            'Device registration is pending. Open SmartGuard on your phone and refresh this dashboard.'
          )

          return
        }

        const currentDeviceId = userSnapshot.data().deviceId
        setDeviceId(currentDeviceId)

        const deviceRef = doc(
          db,
          'users',
          user.uid,
          'devices',
          currentDeviceId
        )

        // LATEST LOCATION LISTENER

        const latestRef = doc(
          deviceRef,
          'locations',
          'latest'
        )

        unsubscribeLocation = onSnapshot(
          latestRef,
          (snapshot) => {
            if (!active) return

            if (snapshot.exists()) {
              setLocation(snapshot.data())
              setDashboardStatus('Device location received')
            } else {
              setLocation(null)

              setDashboardStatus(
                'Waiting for the first location update'
              )
            }
          },
          (error) => {
            console.error('Location listener failed:', error)

            if (active) {
              setDashboardStatus('Unable to load device location')
            }
          }
        )

        // DEVICE HEALTH LISTENER

        const healthRef = doc(
          deviceRef,
          'health',
          'status'
        )

        unsubscribeHealth = onSnapshot(
          healthRef,
          (snapshot) => {
            if (!active) return

            if (snapshot.exists()) {
              setDeviceHealth(snapshot.data())
            } else {
              setDeviceHealth(null)
            }
          },
          (error) => {
            console.error('Device health listener failed:', error)

            if (active) {
              setDeviceHealth(null)
            }
          }
        )

        // LOCATION HISTORY LISTENER

        const historyRef = collection(
          deviceRef,
          'location_history'
        )

        const historyQuery = query(
          historyRef,
          orderBy('recordedAt', 'desc'),
          limit(50)
        )

        unsubscribeHistory = onSnapshot(
          historyQuery,
          (snapshot) => {
            if (!active) return

            setHistory(
              snapshot.docs.map((item) => ({
                id: item.id,
                ...item.data()
              }))
            )
          },
          (error) => {
            console.error('History listener failed:', error)
          }
        )

      } catch (error) {
        console.error('Device loading failed:', error)

        if (active) {
          setDashboardStatus('Error connecting to Firebase')
        }
      }
    }

    loadDevice()

    return () => {
      active = false

      if (unsubscribeLocation) unsubscribeLocation()
      if (unsubscribeHistory) unsubscribeHistory()
      if (unsubscribeHealth) unsubscribeHealth()
    }
  }, [user])

  // =====================================
  // DATE FORMATTING
  // =====================================

  const formatTime = (timestamp) =>
    formatTimestamp(timestamp, {
      dateStyle: 'medium',
      timeStyle: 'short'
    })

  // =====================================
  // DEVICE HEALTH STATUS
  // =====================================

  const healthLastSeenMillis =
    timestampToMillis(deviceHealth?.lastSeenAt)

  const healthAgeMs = healthLastSeenMillis === null
    ? null
    : Math.max(0, clockNow - healthLastSeenMillis)

  const deviceOnlineStatus = healthAgeMs === null
    ? 'Unknown'
    : healthAgeMs <= 3 * 60 * 1000
      ? 'Online'
      : 'Offline'

  // =====================================
  // LATEST LOCATION FRESHNESS
  // =====================================

  const locationLastUpdatedMillis =
    timestampToMillis(location?.recordedAt)

  const locationAgeMs = locationLastUpdatedMillis === null
    ? null
    : Math.max(0, clockNow - locationLastUpdatedMillis)

  const locationIsRecent =
    locationAgeMs !== null &&
    locationAgeMs <= 3 * 60 * 1000

  const healthValue = (value) =>
    value === true
      ? 'Enabled'
      : value === false
        ? 'Disabled'
        : 'Unknown'

  const batteryValue = Number(deviceHealth?.batteryPercent)

  // =====================================
  // LOCATION HISTORY DATA
  // =====================================

  const historyWithCoordinates = history
    .filter(
      (item) =>
        validCoordinate(item.latitude) &&
        validCoordinate(item.longitude)
    )
    .map((item) => ({
      ...item,
      latitude: Number(item.latitude),
      longitude: Number(item.longitude)
    }))

  const isInFilter = (item, filter) => {
    const millis = timestampToMillis(item.recordedAt)

    if (millis === null) return filter === 'all'

    const now = new Date()

    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    )

    const startOfTomorrow = new Date(startOfToday)
    startOfTomorrow.setDate(startOfTomorrow.getDate() + 1)

    const startOfYesterday = new Date(startOfToday)
    startOfYesterday.setDate(startOfYesterday.getDate() - 1)

    if (filter === 'today') {
      return millis >= startOfToday.getTime() &&
        millis < startOfTomorrow.getTime()
    }

    if (filter === 'yesterday') {
      return millis >= startOfYesterday.getTime() &&
        millis < startOfToday.getTime()
    }

    if (filter === 'week') {
      return millis >= now.getTime() -
        7 * 24 * 60 * 60 * 1000
    }

    return true
  }

  const filteredHistory = historyWithCoordinates
    .filter((item) => isInFilter(item, historyFilter))
    .sort(
      (a, b) =>
        (timestampToMillis(a.recordedAt) || 0) -
        (timestampToMillis(b.recordedAt) || 0)
    )

  const chronologicalHistory = filteredHistory

  const mapPoints = chronologicalHistory.map(
    (item) => [item.latitude, item.longitude]
  )

  const accuracies = historyWithCoordinates
    .map((item) => Number(item.accuracy))
    .filter((accuracy) =>
      Number.isFinite(accuracy) && accuracy >= 0
    )

  const bestAccuracy = accuracies.length
    ? Math.min(...accuracies)
    : null

  const latestHistory = historyWithCoordinates
    .map((item) => ({
      item,
      millis: timestampToMillis(item.recordedAt) || 0
    }))
    .sort((a, b) => b.millis - a.millis)[0]?.item

  const isDuplicateReading = (item) =>
    historyWithCoordinates.some(
      (other) =>
        other.id !== item.id &&
        other.latitude === item.latitude &&
        other.longitude === item.longitude &&
        timestampToMillis(other.recordedAt) ===
          timestampToMillis(item.recordedAt)
    )

  // =====================================
  // LOADING SCREEN
  // =====================================

  if (loading) {
    return (
      <main className="app">
        <h2>Loading SmartGuard...</h2>
      </main>
    )
  }

  // =====================================
  // MAIN USER INTERFACE
  // =====================================

  return (
    <main className="app">

      {/* NAVIGATION */}

      <nav className="navbar">
        <a className="brand" href="#">
          <span className="brand-icon">S</span>
          <span>SmartGuard</span>
        </a>

        {user ? (
          <div className="nav-links">
            <span>{user.email}</span>

            <button
              className="nav-button"
              onClick={handleLogout}
            >
              Sign out
            </button>
          </div>
        ) : (
          <>
            <div className="nav-links">
              <a href="#features">Features</a>
              <a href="#how-it-works">How it works</a>
              <a href="#security">Security</a>
            </div>

            <a href="#login" className="nav-button">
              Sign in
            </a>
          </>
        )}
      </nav>

      {!user ? (
        <>

          {/* HERO SECTION */}

          <section className="hero">
            <div className="hero-content">

              <div className="eyebrow">
                <span className="live-dot" />
                YOUR PERSONAL PHONE SECURITY SYSTEM
              </div>

              <h1>
                Your phone.<br />
                Your security.<br />
                <span>Your peace of mind.</span>
              </h1>

              <p>
                SmartGuard helps you locate your device, view its
                location history and stay informed when your phone
                goes missing.
              </p>

              <div className="hero-actions">
                <a href="#login" className="primary-button">
                  Get started <span>→</span>
                </a>

                <a href="#features" className="secondary-button">
                  Explore features
                </a>
              </div>

              <div className="trust-note">
                <span>✓</span> Secure device access
                <span>✓</span> Location history
              </div>
            </div>

            <div className="hero-visual">
              <div className="glow" />

              <div className="security-card">

                <div className="card-top">
                  <span>DEVICE OVERVIEW</span>

                  <span className="status">
                    <i /> PROTECTED
                  </span>
                </div>

                <div className="phone-art">
                  <div className="phone">
                    <div className="phone-camera" />

                    <div className="phone-screen">
                      <div className="screen-shield">◆</div>
                      <strong>SmartGuard</strong>
                      <small>Your device is protected</small>
                      <div className="screen-line" />
                      <div className="screen-line short" />
                    </div>
                  </div>
                </div>

                <div className="device-info">
                  <div>
                    <small>DEVICE STATUS</small>
                    <strong>Tracking enabled</strong>
                  </div>

                  <span className="tracking-dot" />
                </div>

                <div className="location-preview">
                  <span className="location-icon">⌖</span>

                  <div>
                    <small>LOCATION SERVICES</small>
                    <strong>Ready to locate your device</strong>
                  </div>
                </div>
              </div>

              <div className="floating-badge">
                ✦ Smart protection
              </div>
            </div>
          </section>

          {/* STATS */}

          <section className="stats">
            <div>
              <strong>24/7</strong>
              <span>Device monitoring support</span>
            </div>

            <div>
              <strong>GPS</strong>
              <span>Location tracking</span>
            </div>

            <div>
              <strong>Secure</strong>
              <span>Owner-only access</span>
            </div>
          </section>

          {/* FEATURES */}

          <section className="features" id="features">
            <div className="section-heading">
              <span>SMARTGUARD FEATURES</span>

              <h2>Stay connected to your device.</h2>

              <p>
                Useful tools to help you find and monitor your phone.
              </p>
            </div>

            <div className="feature-grid">

              <article className="feature-card">
                <div className="feature-icon">⌖</div>
                <h3>Device Location</h3>

                <p>
                  View the latest location received from your phone.
                </p>
              </article>

              <article className="feature-card">
                <div className="feature-icon">◷</div>
                <h3>Location History</h3>

                <p>
                  Review previously recorded location updates.
                </p>
              </article>

              <article className="feature-card">
                <div className="feature-icon">⬡</div>
                <h3>Secure Access</h3>

                <p>
                  Access your device through your authenticated account.
                </p>
              </article>

            </div>
          </section>

          {/* LOGIN */}

          <section className="login-section" id="login">
            <div className="login-card">

              <div className="login-symbol">S</div>

              <span className="login-label">
                WELCOME TO SMARTGUARD
              </span>

              <h2>Your device, one step away.</h2>

              <p>
                Sign in to access your personal device dashboard.
              </p>

              <button
                className="google-button"
                type="button"
                onClick={handleGoogleLogin}
              >
                <span className="google-g">G</span>
                Continue with Google
              </button>

              {loginError && (
                <p className="login-note" role="alert">
                  {loginError}
                </p>
              )}

            </div>
          </section>

          {/* FOOTER */}

          <footer id="security">
            <a className="brand footer-brand" href="#">
              <span className="brand-icon">S</span>
              SmartGuard
            </a>

            <span>
              Personal device security and recovery.
            </span>

            <span>© 2026 SmartGuard</span>
          </footer>

        </>
      ) : (

        /* =====================================
           DASHBOARD
        ===================================== */

        <section className="smart-dashboard">

          <header className="dashboard-heading">

            <div>
              <span>SMARTGUARD CONTROL CENTER</span>
              <h1>GPS Tracking Dashboard</h1>
              <p>Signed in as {user.email}</p>
            </div>

            <div className="dashboard-status">
              <span className="live-dot" />
              {dashboardStatus}
            </div>

          </header>

          {/* LOCATION AND DEVICE INFORMATION */}

          <section className="tracking-overview">

            {/* CURRENT LOCATION */}

            <article className="live-location-card">

              <div className="panel-heading">

                <div>
                  <span className="panel-kicker">
                    DEVICE LOCATION
                  </span>

                  <h2>Current Location</h2>
                </div>

                <span className="live-badge">
                  {locationIsRecent
                    ? 'Live update'
                    : location
                      ? 'Last known'
                      : 'Waiting'}
                </span>

              </div>

              {location ? (
                <>

                  <div className="live-coordinate">
                    <span>
                      {Number(location.latitude).toFixed(6)}
                    </span>

                    <small>Latitude</small>
                  </div>

                  <div className="live-coordinate">
                    <span>
                      {Number(location.longitude).toFixed(6)}
                    </span>

                    <small>Longitude</small>
                  </div>

                  <div className="live-meta">
                    <span>
                      {formatAccuracy(location.accuracy)}
                      {' · '}
                      {accuracyLabel(location.accuracy)} accuracy
                    </span>

                    <span>
                      {formatTime(location.recordedAt)}
                    </span>
                  </div>

                  <p className="device-note" role="status">
                    {locationIsRecent
                      ? 'A recent location update has been received.'
                      : 'This is the last location saved. The phone has not sent a recent update; it may be offline or unable to report its location.'}
                  </p>

                  <a
                    className="map-button"
                    href={`https://www.google.com/maps?q=${location.latitude},${location.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open last recorded location
                  </a>

                </>
              ) : (

                <p className="empty-copy">
                  Waiting for your phone to send its first location.
                </p>

              )}

            </article>

            {/* DEVICE INFORMATION */}

            <article className="device-card">

              <div className="panel-heading">
                <div>
                  <span className="panel-kicker">DEVICE</span>
                  <h2>Device Information</h2>
                </div>
              </div>

              <dl className="device-details">

                <div>
                  <dt>Account</dt>
                  <dd>{user.email}</dd>
                </div>

                <div>
                  <dt>Device ID</dt>
                  <dd>{deviceId || 'Not registered yet'}</dd>
                </div>

                <div>
                  <dt>Connection</dt>
                  <dd>{deviceOnlineStatus}</dd>
                </div>

              </dl>

              <p className="device-note">
                Location updates depend on the phone being powered on,
                tracking enabled and network connectivity.
              </p>

            </article>

            {/* DEVICE HEALTH */}

            <article className="device-card health-card">

              <div className="panel-heading">

                <div>
                  <span className="panel-kicker">
                    PHASE 2 · DEVICE HEALTH
                  </span>

                  <h2>Device Health &amp; Status</h2>
                </div>

                <span className="live-badge">
                  {deviceOnlineStatus}
                </span>

              </div>

              <dl className="device-details">

                <div>
                  <dt>Battery</dt>

                  <dd>
                    {deviceHealth &&
                    Number.isFinite(batteryValue) &&
                    batteryValue >= 0
                      ? `${batteryValue}%`
                      : 'Unknown'}
                  </dd>
                </div>

                <div>
                  <dt>GPS</dt>

                  <dd>
                    {healthValue(deviceHealth?.gpsEnabled)}
                  </dd>
                </div>

                <div>
                  <dt>Location permission</dt>

                  <dd>
                    {healthValue(
                      deviceHealth?.locationPermissionGranted
                    )}
                  </dd>
                </div>

                <div>
                  <dt>Network</dt>

                  <dd>
                    {deviceHealth?.networkConnected === true
                      ? 'Connected'
                      : deviceHealth?.networkConnected === false
                        ? 'Disconnected'
                        : 'Unknown'}
                  </dd>
                </div>

                <div>
                  <dt>Network type</dt>

                  <dd>
                    {deviceHealth?.networkType || 'Unknown'}
                  </dd>
                </div>

                <div>
                  <dt>Last seen</dt>

                  <dd>
                    {healthLastSeenMillis === null
                      ? 'No health update received'
                      : formatTime(deviceHealth.lastSeenAt)}
                  </dd>
                </div>

              </dl>

              <p className="device-note">
                Online status is estimated from the last health update.
                A stale update does not prove that the phone is powered off.
              </p>

            </article>

          </section>

          {/* HISTORY SUMMARY */}

          <section
            className="history-summary"
            aria-label="Location history summary"
          >

            <article>
              <span>Total records</span>
              <strong>{historyWithCoordinates.length}</strong>
              <small>Available readings</small>
            </article>

            <article>
              <span>Latest location</span>

              <strong>
                {latestHistory
                  ? `${latestHistory.latitude.toFixed(4)}, ${latestHistory.longitude.toFixed(4)}`
                  : 'Unavailable'}
              </strong>

              <small>
                {latestHistory
                  ? formatTime(latestHistory.recordedAt)
                  : 'No readings yet'}
              </small>
            </article>

            <article>
              <span>Best GPS accuracy</span>

              <strong>
                {bestAccuracy === null
                  ? 'Unavailable'
                  : formatAccuracy(bestAccuracy)}
              </strong>

              <small>Lowest recorded accuracy value</small>
            </article>

            <article>
              <span>Last updated</span>

              <strong>
                {latestHistory
                  ? formatTimestamp(
                      latestHistory.recordedAt,
                      { timeStyle: 'short' }
                    )
                  : 'Unavailable'}
              </strong>

              <small>
                {latestHistory
                  ? formatTimestamp(
                      latestHistory.recordedAt,
                      { dateStyle: 'medium' }
                    )
                  : 'No readings yet'}
              </small>
            </article>

          </section>

          {/* LOCATION HISTORY */}

          <section className="history-workspace">

            <div className="history-toolbar">

              <div>
                <span className="panel-kicker">
                  LOCATION HISTORY
                </span>

                <h2>Recorded Route</h2>
              </div>

              <div
                className="history-filters"
                aria-label="Filter location history"
              >

                {[
                  ['today', 'Today'],
                  ['yesterday', 'Yesterday'],
                  ['week', 'Last 7 days'],
                  ['all', 'All records']
                ].map(([value, label]) => (

                  <button
                    type="button"
                    key={value}
                    className={
                      historyFilter === value ? 'active' : ''
                    }
                    onClick={() => setHistoryFilter(value)}
                  >
                    {label}
                  </button>

                ))}

              </div>

            </div>

            <div className="tracking-content">

              {/* ROUTE MAP */}

              <article className="route-map-card">

                <div className="map-header">

                  <div>
                    <h3>Route Map</h3>

                    <p>
                      {chronologicalHistory.length} points in selected range
                    </p>
                  </div>

                  <span className="map-legend">
                    <i /> Recorded route
                  </span>

                </div>

                {mapPoints.length ? (

                  <MapContainer
                    center={mapPoints[0]}
                    zoom={13}
                    scrollWheelZoom
                    className="route-map"
                  >

                    <TileLayer
                      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />

                    <FitMapPoints points={mapPoints} />

                    {mapPoints.length > 1 && (

                      <Polyline
                        positions={mapPoints}
                        pathOptions={{
                          color: '#55d8c4',
                          weight: 4,
                          opacity: 0.85
                        }}
                      />

                    )}

                    {chronologicalHistory.map((item) => (

                      <Marker
                        key={item.id}
                        position={[
                          item.latitude,
                          item.longitude
                        ]}
                        icon={createMarkerIcon(
                          selectedHistoryId === item.id
                        )}
                        eventHandlers={{
                          click: () =>
                            setSelectedHistoryId(item.id)
                        }}
                      >

                        <Popup>
                          {formatTime(item.recordedAt)}
                          <br />
                          Accuracy {formatAccuracy(item.accuracy)}
                        </Popup>

                      </Marker>

                    ))}

                  </MapContainer>

                ) : (

                  <div className="map-empty">
                    No recorded points match this filter.
                  </div>

                )}

              </article>

              {/* LOCATION TIMELINE */}

              <article className="history-timeline-card">

                <div className="timeline-heading">

                  <div>
                    <h3>Location Timeline</h3>
                    <p>Oldest to newest</p>
                  </div>

                  <span>
                    {chronologicalHistory.length} records
                  </span>

                </div>

                {chronologicalHistory.length === 0 ? (

                  <p className="empty-copy">
                    No location history is available for this range.
                  </p>

                ) : (

                  <div className="history-timeline">

                    {chronologicalHistory.map((item) => (

                      <div
                        role="button"
                        tabIndex={0}
                        className={`history-timeline-item${selectedHistoryId === item.id ? ' selected' : ''}`}
                        key={item.id}
                        onClick={() =>
                          setSelectedHistoryId(item.id)
                        }
                        onKeyDown={(event) => {
                          if (
                            event.key === 'Enter' ||
                            event.key === ' '
                          ) {
                            event.preventDefault()
                            setSelectedHistoryId(item.id)
                          }
                        }}
                      >

                        <span className="timeline-node" />

                        <div className="timeline-content">

                          <div className="timeline-time">

                            <strong>
                              {formatTimestamp(
                                item.recordedAt,
                                { dateStyle: 'medium' }
                              )}
                            </strong>

                            <span>
                              {formatTimestamp(
                                item.recordedAt,
                                { timeStyle: 'short' }
                              )}
                            </span>

                          </div>

                          <div className="coordinate-grid">

                            <span>
                              <small>LAT</small>
                              {item.latitude.toFixed(6)}
                            </span>

                            <span>
                              <small>LNG</small>
                              {item.longitude.toFixed(6)}
                            </span>

                          </div>

                          <div className="timeline-meta">

                            <span>
                              {formatAccuracy(item.accuracy)}
                              {' · '}
                              {accuracyLabel(item.accuracy)} accuracy
                            </span>

                            {isDuplicateReading(item) && (
                              <em>Repeated reading</em>
                            )}

                            <a
                              href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(event) =>
                                event.stopPropagation()
                              }
                            >
                              View on Google Maps
                            </a>

                          </div>

                        </div>

                      </div>

                    ))}

                  </div>

                )}

              </article>

            </div>

          </section>

        </section>

      )}

    </main>
  )
}

export default App
