/* ============================================================
   Authentication Layer
   Supports Firebase Authentication + Firestore (for real cloud deployment)
   and localStorage-based mock Auth (for instant local testing).
   ============================================================ */

const Auth = (() => {
  let authCallbacks = [];
  let currentUser = null;

  // Initialize Auth module
  function init() {
    // Hardcoded demo sessions are only permitted in offline mock mode
    if (!FirebaseAvailable) {
      const isSupervisorSession = localStorage.getItem('perfbook_supervisor_session') === 'true';
      if (isSupervisorSession) {
        currentUser = {
          uid: 'hardcoded_supervisor_uid',
          email: 'supervisor@icsbook.info',
          displayName: 'Supervisor',
          role: 'supervisor',
          supervisedUposakhas: ['Safa', 'Marwa', 'Jabale Arafa']
        };
        setTimeout(() => triggerCallbacks(), 100);
        return;
      }

      const isAdminSession = localStorage.getItem('perfbook_admin_session') === 'true';
      if (isAdminSession) {
        currentUser = {
          uid: 'hardcoded_admin_uid',
          email: 'admin@icsbook.info',
          displayName: 'Admin',
          role: 'admin'
        };
        setTimeout(() => triggerCallbacks(), 100);
        return;
      }
    } else {
      localStorage.removeItem('perfbook_supervisor_session');
      localStorage.removeItem('perfbook_admin_session');
    }

    if (FirebaseAvailable) {
      // Listen to real Firebase auth changes
      firebase.auth().onAuthStateChanged(async (firebaseUser) => {
        if (firebaseUser && firebaseUser.emailVerified) {
          try {
            // Get user role/profile from Firestore
            const doc = await dbFirestore.collection('users').doc(firebaseUser.uid).get();
            if (doc.exists) {
              const profile = doc.data();
              currentUser = {
                uid: firebaseUser.uid,
                email: firebaseUser.email,
                displayName: profile.displayName || firebaseUser.displayName || 'User',
                role: profile.role || 'member',
                ...profile
              };
            } else {
              const pendingRaw = localStorage.getItem('perfbook_pending_profile_' + firebaseUser.uid);
              if (pendingRaw) {
                const pending = JSON.parse(pendingRaw);
                const userProfile = {
                  uid: firebaseUser.uid,
                  email: firebaseUser.email,
                  displayName: pending.displayName || firebaseUser.displayName || 'User',
                  role: 'member',
                  createdAt: new Date().toISOString(),
                  mobile: pending.mobile || '',
                  university: pending.university || '',
                  bloodGroup: pending.bloodGroup || '',
                  sakha: '',
                  thana: '',
                  ward: '',
                  uposakha: '',
                  supervisedUposakhas: []
                };
                await dbFirestore.collection('users').doc(firebaseUser.uid).set(userProfile);
                localStorage.removeItem('perfbook_pending_profile_' + firebaseUser.uid);
                currentUser = userProfile;
              } else {
                // The user profile has been deleted by an admin!
                console.warn("User profile not found in Firestore. Signing out deleted user.");
                await firebase.auth().signOut();
                currentUser = null;
              }
            }
          } catch (e) {
            console.error("Error fetching Firestore user profile:", e);
            currentUser = {
              uid: firebaseUser.uid,
              email: firebaseUser.email,
              displayName: firebaseUser.displayName || 'User',
              role: 'member'
            };
          }
        } else {
          currentUser = null;
        }
        triggerCallbacks();
      });
    } else {
      // Initialize default mock users if none exist or merge missing seeds in localStorage
      let users = JSON.parse(localStorage.getItem('perfbook_mock_users') || '[]');
      
      // Clean up all mock dummy users (any uid starting with mock_uid_)
      const originalLength = users.length;
      users = users.filter(u => !u.uid.startsWith('mock_uid_'));
      if (users.length !== originalLength) {
        localStorage.setItem('perfbook_mock_users', JSON.stringify(users));
      }

      // Mock Auth initialization using localStorage
      const session = localStorage.getItem('perfbook_mock_session');
      if (session) {
        try {
          const parsed = JSON.parse(session);
          const latestUser = users.find(u => u.uid === parsed.uid);
          if (latestUser) {
            currentUser = { ...latestUser };
            delete currentUser.password;
            localStorage.setItem('perfbook_mock_session', JSON.stringify(currentUser));
          } else {
            // User was deleted! Clear session
            currentUser = null;
            localStorage.removeItem('perfbook_mock_session');
          }
        } catch {
          currentUser = null;
        }
      } else {
        currentUser = null;
      }
      // Delay slightly to match async firebase load behavior
      setTimeout(() => triggerCallbacks(), 100);
    }
  }

  // Register state change listener
  function onAuthStateChanged(callback) {
    authCallbacks.push(callback);
    // Trigger immediately with current state if loaded
    callback(currentUser);
    return () => {
      authCallbacks = authCallbacks.filter(cb => cb !== callback);
    };
  }

  function triggerCallbacks() {
    authCallbacks.forEach(cb => cb(currentUser));
  }

  // Get currently logged-in user
  function getCurrentUser() {
    return currentUser;
  }

  // ---- Login ----
  async function login(email, password) {
    // Hardcoded demo logins are only permitted in offline mock mode
    if (!FirebaseAvailable) {
      if (email.toLowerCase() === 'admin@icsbook.info' && password === 'admin123') {
        currentUser = {
          uid: 'hardcoded_admin_uid',
          email: 'admin@icsbook.info',
          displayName: 'Admin',
          role: 'admin'
        };
        localStorage.setItem('perfbook_admin_session', 'true');
        triggerCallbacks();
        return currentUser;
      }

      if (email.toLowerCase() === 'supervisor@icsbook.info' && password === 'supervisor123') {
        currentUser = {
          uid: 'hardcoded_supervisor_uid',
          email: 'supervisor@icsbook.info',
          displayName: 'Supervisor',
          role: 'supervisor',
          supervisedUposakhas: ['Safa', 'Marwa', 'Jabale Arafa']
        };
        localStorage.setItem('perfbook_supervisor_session', 'true');
        triggerCallbacks();
        return currentUser;
      }
    }

    if (FirebaseAvailable) {
      const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
      // Ensure email is verified
      if (!cred.user.emailVerified) {
        await firebase.auth().signOut();
        throw new Error("Your email address is not verified. Please check your inbox or spam folder for the verification link.");
      }
      // Fetch profile synchronously so currentUser is populated before login() returns,
      // preventing router from evaluating null user and bouncing back to login page.
      try {
        const doc = await dbFirestore.collection('users').doc(cred.user.uid).get();
        if (doc.exists) {
          const profile = doc.data();
          currentUser = {
            uid: cred.user.uid,
            email: cred.user.email,
            displayName: profile.displayName || cred.user.displayName || 'User',
            role: profile.role || 'member',
            ...profile
          };
        } else {
          const pendingRaw = localStorage.getItem('perfbook_pending_profile_' + cred.user.uid);
          if (pendingRaw) {
            const pending = JSON.parse(pendingRaw);
            const userProfile = {
              uid: cred.user.uid,
              email: cred.user.email,
              displayName: pending.displayName || cred.user.displayName || 'User',
              role: 'member',
              createdAt: new Date().toISOString(),
              mobile: pending.mobile || '',
              university: pending.university || '',
              bloodGroup: pending.bloodGroup || '',
              sakha: '',
              thana: '',
              ward: '',
              uposakha: '',
              supervisedUposakhas: []
            };
            await dbFirestore.collection('users').doc(cred.user.uid).set(userProfile);
            localStorage.removeItem('perfbook_pending_profile_' + cred.user.uid);
            currentUser = userProfile;
          } else {
            currentUser = {
              uid: cred.user.uid,
              email: cred.user.email,
              displayName: cred.user.displayName || 'User',
              role: 'member'
            };
          }
        }
      } catch (e) {
        console.error('Error fetching profile after login:', e);
        currentUser = {
          uid: cred.user.uid,
          email: cred.user.email,
          displayName: cred.user.displayName || 'User',
          role: 'member'
        };
      }
      triggerCallbacks();
      return currentUser;
    } else {
      // Mock Login
      const users = JSON.parse(localStorage.getItem('perfbook_mock_users') || '[]');
      const user = users.find(u => u.email === email && u.password === password);
      if (!user) {
        throw new Error("Invalid email or password");
      }
      currentUser = { ...user };
      delete currentUser.password;
      localStorage.setItem('perfbook_mock_session', JSON.stringify(currentUser));
      triggerCallbacks();
      return currentUser;
    }
  }

  // ---- Login with Google ----
  async function loginWithGoogle() {
    if (FirebaseAvailable) {
      const provider = new firebase.auth.GoogleAuthProvider();
      let cred;
      const isCapacitor = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
      const CapFirebaseAuth = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.FirebaseAuthentication;

      if (isCapacitor && CapFirebaseAuth && typeof CapFirebaseAuth.signInWithGoogle === 'function') {
        const result = await CapFirebaseAuth.signInWithGoogle();
        const idToken = result && result.credential && result.credential.idToken;
        if (!idToken) throw new Error('Google Sign-In did not return an ID token.');
        const oauthCred = firebase.auth.GoogleAuthProvider.credential(idToken);
        cred = await firebase.auth().signInWithCredential(oauthCred);
      } else {
        try {
          cred = await firebase.auth().signInWithPopup(provider);
        } catch (popupErr) {
          if (popupErr && (popupErr.code === 'auth/popup-blocked' || popupErr.code === 'auth/operation-not-supported-in-this-environment' || isCapacitor)) {
            await firebase.auth().signInWithRedirect(provider);
            return null;
          }
          throw popupErr;
        }
      }
      
      // Google accounts are pre-verified. Check/create user profile in Firestore
      const doc = await dbFirestore.collection('users').doc(cred.user.uid).get();
      let role = 'member';
      let profile = {};
      if (doc.exists) {
        profile = doc.data();
        role = profile.role || 'member';
      } else {
        profile = {
          uid: cred.user.uid,
          email: cred.user.email,
          displayName: cred.user.displayName || 'Google User',
          role: 'member',
          createdAt: new Date().toISOString(),
          mobile: '',
          university: '',
          bloodGroup: '',
          sakha: '',
          thana: '',
          ward: '',
          uposakha: '',
          supervisedUposakhas: []
        };
        await dbFirestore.collection('users').doc(cred.user.uid).set(profile);
      }

      currentUser = {
        uid: cred.user.uid,
        email: cred.user.email,
        displayName: cred.user.displayName || 'Google User',
        role: role,
        ...profile
      };
      triggerCallbacks();
      return cred.user;
    } else {
      // Mock Google Login
      const mockUid = 'mock_google_uid';
      const mockEmail = 'googleuser@gmail.com';
      const mockName = 'Google User';
      
      const users = JSON.parse(localStorage.getItem('perfbook_mock_users') || '[]');
      let existingUser = users.find(u => u.email === mockEmail);
      if (!existingUser) {
        existingUser = {
          uid: mockUid,
          email: mockEmail,
          displayName: mockName,
          role: 'member',
          createdAt: new Date().toISOString(),
          mobile: '',
          university: '',
          bloodGroup: '',
          sakha: '',
          thana: '',
          ward: '',
          uposakha: '',
          supervisedUposakhas: []
        };
        users.push(existingUser);
        localStorage.setItem('perfbook_mock_users', JSON.stringify(users));
      }
      
      currentUser = { ...existingUser };
      delete currentUser.password;
      localStorage.setItem('perfbook_mock_session', JSON.stringify(currentUser));
      triggerCallbacks();
      return currentUser;
    }
  }

  // ---- Register ----
  async function register(email, password, displayName, additionalData = {}) {
    const mobile = additionalData.mobile || '';
    if (FirebaseAvailable) {
      let cred;
      try {
        // Create user auth account first so Firestore requests are authenticated
        cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
      } catch (authErr) {
        // If a previous signup attempt created the Auth user but didn't finish verification, resend the link
        if (authErr && authErr.code === 'auth/email-already-in-use') {
          try {
            const existingCred = await firebase.auth().signInWithEmailAndPassword(email, password);
            if (!existingCred.user.emailVerified) {
              localStorage.setItem('perfbook_pending_profile_' + existingCred.user.uid, JSON.stringify({
                displayName,
                mobile,
                university: additionalData.university || '',
                bloodGroup: additionalData.bloodGroup || ''
              }));
              await existingCred.user.sendEmailVerification();
              await firebase.auth().signOut();
              return existingCred.user;
            }
            await firebase.auth().signOut();
            throw new Error("This email is already registered and verified. Please log in.");
          } catch (signInErr) {
            if (signInErr.message && signInErr.message.includes("already registered")) throw signInErr;
            throw authErr;
          }
        }
        throw authErr;
      }

      // Save pending profile locally in case Firestore rules require email_verified before writing users/{uid}
      localStorage.setItem('perfbook_pending_profile_' + cred.user.uid, JSON.stringify({
        displayName,
        mobile,
        university: additionalData.university || '',
        bloodGroup: additionalData.bloodGroup || ''
      }));

      // Update display name
      await cred.user.updateProfile({ displayName });

      // Send verification email with clickable link to user's inbox BEFORE Firestore writes
      await cred.user.sendEmailVerification();

      // Check if phone number already exists (skip gracefully if rules disallow listing users)
      if (mobile) {
        try {
          const querySnapshot = await dbFirestore.collection('users')
            .where('mobile', '==', mobile)
            .limit(1)
            .get();
          if (!querySnapshot.empty) {
            localStorage.removeItem('perfbook_pending_profile_' + cred.user.uid);
            await cred.user.delete().catch(() => {});
            throw new Error("Mobile number already registered by another account.");
          }
        } catch (mobileErr) {
          if (mobileErr && mobileErr.message === "Mobile number already registered by another account.") {
            throw mobileErr;
          }
          if (!mobileErr || mobileErr.code !== 'permission-denied') {
            console.warn("Mobile uniqueness check skipped:", mobileErr);
          }
        }
      }

      // Save user profile & default role 'member' to Firestore (deferred to first verified login if permission-denied)
      const userProfile = {
        uid: cred.user.uid,
        email,
        displayName,
        role: 'member',
        createdAt: new Date().toISOString(),
        mobile: additionalData.mobile || '',
        university: additionalData.university || '',
        bloodGroup: additionalData.bloodGroup || '',
        sakha: '',
        thana: '',
        ward: '',
        uposakha: '',
        supervisedUposakhas: []
      };
      try {
        await dbFirestore.collection('users').doc(cred.user.uid).set(userProfile);
        localStorage.removeItem('perfbook_pending_profile_' + cred.user.uid);
      } catch (fsErr) {
        if (fsErr && fsErr.code === 'permission-denied') {
          console.warn("Firestore profile write deferred until email verification:", fsErr);
        } else {
          throw fsErr;
        }
      }

      // Sign out immediately so they must verify via the email link before logging in
      await firebase.auth().signOut();

      return cred.user;
    } else {
      // Mock Register
      const users = JSON.parse(localStorage.getItem('perfbook_mock_users') || '[]');
      if (users.some(u => u.email === email)) {
        throw new Error("Email already registered");
      }
      if (mobile && users.some(u => u.mobile === mobile)) {
        throw new Error("Mobile number already registered by another account.");
      }

      const newUser = {
        uid: 'mock_uid_' + Math.random().toString(36).substr(2, 9),
        email,
        password,
        displayName,
        role: 'member',
        createdAt: new Date().toISOString(),
        mobile: additionalData.mobile || '',
        university: additionalData.university || '',
        bloodGroup: additionalData.bloodGroup || '',
        sakha: '',
        thana: '',
        ward: '',
        uposakha: '',
        supervisedUposakhas: []
      };
      
      users.push(newUser);
      localStorage.setItem('perfbook_mock_users', JSON.stringify(users));

      // We do not auto-login in mock mode to simulate needing to log in next
      return newUser;
    }
  }

  // ---- Resend Email Verification ----
  async function resendVerification(email, password) {
    if (FirebaseAvailable) {
      const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
      await cred.user.sendEmailVerification();
      await firebase.auth().signOut();
    } else {
      throw new Error("Email verification is already auto-completed in offline mock mode.");
    }
  }

  // ---- Logout ----
  async function logout() {
    localStorage.removeItem('perfbook_supervisor_session');
    localStorage.removeItem('perfbook_admin_session');
    localStorage.removeItem('perfbook_mock_session');
    currentUser = null;
    if (FirebaseAvailable) {
      try {
        await firebase.auth().signOut();
      } catch (err) {
        console.warn("Firebase signOut error:", err);
      }
    }
    triggerCallbacks();
  }

  return {
    init,
    onAuthStateChanged,
    getCurrentUser,
    login,
    loginWithGoogle,
    register,
    resendVerification,
    logout
  };
})();

// Initialize Auth module right away
Auth.init();
