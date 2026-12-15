(() => {
  const cfg = window;
  const message = document.getElementById('loginError');
  const loginButton = document.querySelector('.login-submit');
  const emailInput = document.getElementById('loginUser');
  const roleText = { admin: 'Admin', staff: 'Staff' };
  let db = null;
  let currentUser = null;
  let lastUpdatedAt = null;
  let lastRemote = null;
  let lastWrite = Promise.resolve();
  let applyingRemote = false;
  let refreshTimer = null;
  let recoveryMode = false;

  if (emailInput) {
    emailInput.type = 'email';
    emailInput.autocomplete = 'username';
    emailInput.placeholder = 'name@example.com';
    const label = document.querySelector('label[for="loginUser"]');
    if (label) label.textContent = 'Work email';
  }
  const hint = document.querySelector('.demo-hint');
  if (hint) hint.textContent = 'Sign in with an account created for Hotel Kedar Hill. Your assigned role controls what you can change.';
  const foot = document.querySelector('.login-foot');
  if (foot) foot.textContent = 'Changes are saved to the shared Hotel Kedar Hill database and recorded with the account that made them.';

  const resetButton = document.createElement('button');
  resetButton.type = 'button';
  resetButton.textContent = 'Forgot password?';
  resetButton.style.cssText = 'display:block;margin:12px auto 0;background:none;border:0;color:#477a5b;text-decoration:underline;cursor:pointer';
  if (loginButton) loginButton.insertAdjacentElement('afterend', resetButton);

  if (window.supabase && cfg.HKH_SUPABASE_URL && cfg.HKH_SUPABASE_ANON_KEY) {
    db = window.supabase.createClient(cfg.HKH_SUPABASE_URL, cfg.HKH_SUPABASE_ANON_KEY);
    db.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        recoveryMode = true;
        document.getElementById('loginPass').autocomplete = 'new-password';
        const passLabel = document.querySelector('label[for="loginPass"]');
        if (passLabel) passLabel.textContent = 'New password';
        loginButton.textContent = 'Save new password';
        setMessage('Choose a new password for your hotel account.', false);
      }
    });
  }

  resetButton.onclick = async () => {
    const email = emailInput.value.trim();
    if (!db) return setMessage('The shared database is not connected.');
    if (!email) return setMessage('Enter your work email first.');
    resetButton.disabled = true;
    try {
      const { error } = await db.auth.resetPasswordForEmail(email, {
        redirectTo: 'https://aditya-singh-08.github.io/hotel-kedar-hill-enterprise-web/'
      });
      if (error) throw error;
      setMessage('If this account exists, Supabase has sent a password reset link to your email.', false);
    } catch (error) {
      setMessage('Could not send the reset link: ' + (error.message || 'try again later'));
    } finally {
      resetButton.disabled = false;
    }
  };

  function setMessage(text, isError = true) {
    if (message) {
      message.textContent = text;
      message.style.color = isError ? '#b65349' : '#477a5b';
    }
  }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function localPayload() {
    return { data: d, deliveryApps, events, rooms };
  }
  function emptyPayload() {
    const clean = copy(d);
    clean.sales = 0;
    clean.cost = 0;
    clean.inv = [];
    clean.menu = [];
    clean.rec = [];
    clean.notifications = [];
    clean.dailySales = { [dayKey()]: { sales: 0, cost: 0, items: [] } };
    return { data: clean, deliveryApps: [], events: [], rooms: copy(rooms) };
  }
  function applyRemote(row) {
    if (!row || !row.payload) return;
    applyingRemote = true;
    d = row.payload.data;
    deliveryApps = row.payload.deliveryApps || [];
    events = row.payload.events || [];
    rooms = row.payload.rooms || rooms;
    d.notifications = d.notifications || [];
    d.rec = d.rec || [];
    d.dailySales = d.dailySales || {};
    localStorage.setItem('hkh-data', JSON.stringify(d));
    localStorage.setItem('hkh-delivery', JSON.stringify(deliveryApps));
    localStorage.setItem('hkh-events', JSON.stringify(events));
    localStorage.setItem('hkh-roomrates', JSON.stringify(rooms));
    applyingRemote = false;
    lastRemote = copy(row);
    lastUpdatedAt = row.updated_at;
  }
  async function fetchRemote() {
    const { data, error } = await db.rpc('hkh_load_workspace');
    if (error) throw error;
    return data;
  }
  async function writeRemote(payload, action) {
    const { data, error } = await db.rpc('hkh_save_workspace', {
      p_payload: payload,
      p_action: action
    });
    if (error) throw error;
    if (data) {
      lastRemote = copy(data);
      lastUpdatedAt = data.updated_at;
    }
  }
  function actionLabel() {
    if (mode === 'deliveryEdit' || mode === 'deliveryAdd') {
      const ix = Number(document.getElementById('modal').dataset.index);
      const app = mode === 'deliveryEdit' ? deliveryApps[ix] : null;
      return (mode === 'deliveryEdit' ? 'Updated delivery totals: ' + ((app && app.name) || 'delivery app') : 'Added delivery app');
    }
    const record = d.rec && d.rec[0];
    if (record && record[1] && record[3]) return record[1] + ': ' + record[3];
    return 'Updated shared hotel records';
  }
  function persistShared(action) {
    localStorage.setItem('hkh-data', JSON.stringify(d));
    if (applyingRemote || !db || !currentUser) return Promise.resolve();
    const snapshot = copy(localPayload());
    const label = action || actionLabel();
    lastWrite = lastWrite.catch(() => {}).then(() => writeRemote(snapshot, label));
    lastWrite.catch(() => {});
    return lastWrite;
  }
  window.persist = persistShared;

  function showStartupError(error) {
    const msg = String(error && error.message || error || 'Unknown database error');
    setMessage(msg.includes('Invalid login') || msg.includes('credentials')
      ? 'Email or password is incorrect.'
      : 'Could not connect to the shared database: ' + msg);
  }
  async function refreshFromServer(showNotice) {
    const remote = await fetchRemote();
    if (!remote || !remote.payload) return;
    if (!lastUpdatedAt || remote.updated_at !== lastUpdatedAt) {
      applyRemote(remote);
      if (showNotice) {
        render();
        const toast = document.getElementById('toast');
        toast.textContent = 'Shared records updated from another device';
        toast.classList.add('on');
        setTimeout(() => toast.classList.remove('on'), 2800);
      }
    }
  }

  const localStartApp = window.hkhStartApp;
  window.hkhStartApp = function (selectedRole) {
    if (!currentUser) throw new Error('Sign in through the shared database first.');
    return localStartApp(selectedRole);
  };

  window.hkhEnter = async function () {
    const email = emailInput.value.trim();
    const password = document.getElementById('loginPass').value;
    const selectedRole = document.getElementById('loginForm').dataset.role || 'admin';
    if (!email || !password) return setMessage('Enter your work email and password.');
    if (!db) return setMessage('Database is not connected yet. Add the Supabase project URL and publishable key to config.js.');
    loginButton.disabled = true;
    loginButton.textContent = 'Connecting…';
    try {
      if (recoveryMode) {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw error;
        await db.auth.signOut();
        recoveryMode = false;
        document.getElementById('loginPass').value = '';
        document.getElementById('loginPass').autocomplete = 'current-password';
        const passLabel = document.querySelector('label[for="loginPass"]');
        if (passLabel) passLabel.textContent = 'Password';
        setMessage('Password updated. Sign in with your new password.', false);
        return;
      }
      const { data: authData, error: authError } = await db.auth.signInWithPassword({ email, password });
      if (authError) throw authError;
      currentUser = authData.user;
      const { data: assignedRole, error: roleError } = await db.rpc('hkh_my_role');
      if (roleError) throw roleError;
      if (assignedRole !== selectedRole) {
        await db.auth.signOut();
        currentUser = null;
        throw new Error('This account is assigned to the ' + roleText[assignedRole] + ' role. Select that role and sign in again.');
      }
      role = assignedRole;
      let remote = await fetchRemote();
      if (!remote || !remote.payload) {
        if (role !== 'admin') throw new Error('An admin must initialize the shared workspace before staff can sign in.');
        await writeRemote(emptyPayload(), 'Initialized shared hotel workspace');
        remote = await fetchRemote();
      }
      applyRemote(remote);
      window.hkhStartApp(assignedRole);
      setMessage('', false);
      if (refreshTimer) clearInterval(refreshTimer);
      refreshTimer = setInterval(() => refreshFromServer(true).catch(err => console.error('Shared refresh failed:', err)), 12000);
    } catch (error) {
      currentUser = null;
      showStartupError(error);
      if (db) await db.auth.signOut().catch(() => {});
    } finally {
      loginButton.disabled = false;
      loginButton.textContent = 'Sign in as ' + roleText[selectedRole];
    }
  };

  const oldSave = window.save;
  window.save = async function () {
    if (!currentUser) return setMessage('Please sign in before saving.');
    oldSave();
    try {
      await lastWrite;
    } catch (error) {
      if (lastRemote) { applyRemote(lastRemote); render(); }
      const toast = document.getElementById('toast');
      toast.textContent = 'Save failed: ' + (error.message || 'database unavailable');
      toast.classList.add('on');
    }
  };
  const oldToggle = window.toggle;
  window.toggle = async function (index) {
    if (!currentUser || role !== 'admin') return;
    oldToggle(index);
    try { await lastWrite; }
    catch (error) { if (lastRemote) { applyRemote(lastRemote); render(); } showStartupError(error); }
  };
  window.deleteEvent = async function (index) {
    if (!currentUser || role !== 'admin') return;
    const ev = events[index];
    if (!ev || !confirm('Delete event “' + ev.name + '”?')) return;
    events.splice(index, 1);
    localStorage.setItem('hkh-events', JSON.stringify(events));
    persistShared('Deleted banquet event: ' + ev.name);
    render();
    try { await lastWrite; }
    catch (error) { if (lastRemote) { applyRemote(lastRemote); render(); } showStartupError(error); }
  };
  window.markNotification = async function (index) {
    if (!currentUser || !d.notifications || !d.notifications[index]) return;
    const note = d.notifications[index];
    note.read = true;
    persistShared('Marked staff notification seen: ' + note.message);
    renderNotifications();
    try { await lastWrite; }
    catch (error) { if (lastRemote) { applyRemote(lastRemote); render(); } showStartupError(error); }
  };

  document.getElementById('logoutBtn').onclick = async () => {
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = null;
    if (db) await db.auth.signOut().catch(() => {});
    currentUser = null;
    document.getElementById('appShell').style.display = 'none';
    document.getElementById('loginScreen').style.display = 'grid';
    document.getElementById('loginPass').value = '';
    setMessage('');
  };
})();

