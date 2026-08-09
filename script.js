/* ============================================================
   FitCoach AI — AI Fitness Coach
   Vanilla JS application logic (no frameworks, no build step)
   ============================================================ */
(function(){
"use strict";

/* ---------- tiny DOM helpers ---------- */
const $  = (sel, ctx=document) => ctx.querySelector(sel);
const $$ = (sel, ctx=document) => Array.from(ctx.querySelectorAll(sel));
const on = (el, ev, fn) => el && el.addEventListener(ev, fn);

/* ---------- date helpers (local-time safe) ---------- */
function dateKey(d = new Date()){
  const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}
function addDays(d, n){ const c = new Date(d); c.setDate(c.getDate()+n); return c; }
function prettyDate(d = new Date()){
  return d.toLocaleDateString(undefined, { weekday:'long', month:'long', day:'numeric' });
}

/* ---------- storage helpers ---------- */
const store = {
  get(key, fallback=null){
    try{ const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
    catch(e){ return fallback; }
  },
  set(key, val){ try{ localStorage.setItem(key, JSON.stringify(val)); return true; }catch(e){ return false; } },
  remove(key){ localStorage.removeItem(key); }
};

/* ---------- toast notifications ---------- */
function toast(message, type='info', icon){
  const container = $('#toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const defaultIcon = type === 'success' ? '✅' : type === 'error' ? '⚠️' : '💡';
  el.innerHTML = `<span class="toast-icon">${icon || defaultIcon}</span><span>${message}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 220);
  }, 3200);
}

/* ---------- confirm modal ---------- */
function confirmModal(title, body, onConfirm){
  const overlay = $('#modalOverlay');
  $('#modalTitle').textContent = title;
  $('#modalBody').textContent = body;
  overlay.classList.add('open');
  const cleanup = () => { overlay.classList.remove('open'); confirmBtn.removeEventListener('click', confirmHandler); cancelBtn.removeEventListener('click', cancelHandler); };
  const confirmBtn = $('#modalConfirm'), cancelBtn = $('#modalCancel');
  function confirmHandler(){ cleanup(); onConfirm(); }
  function cancelHandler(){ cleanup(); }
  confirmBtn.addEventListener('click', confirmHandler);
  cancelBtn.addEventListener('click', cancelHandler);
}

/* ============================================================
   APP STATE
   ============================================================ */
let currentUser = null;   // email acts as user id
let profile = null;       // profile object for current user
const onboardData = {};   // temp collector during onboarding

/* ============================================================
   AUTH
   ============================================================ */
function getUsers(){ return store.get('pulse_users', {}); }
function saveUsers(u){ store.set('pulse_users', u); }

function switchAuthTab(tab){
  $$('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.auth-form').forEach(f => f.classList.remove('active'));
  $(`#${tab}Form`).classList.add('active');
}
on($('.auth-tabs'), 'click', e => {
  const btn = e.target.closest('.auth-tab');
  if(btn) switchAuthTab(btn.dataset.tab);
});

function validEmail(v){ return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }

on($('#loginForm'), 'submit', e => {
  e.preventDefault();
  const email = $('#loginEmail').value.trim().toLowerCase();
  const pass = $('#loginPassword').value;
  $('#loginEmailError').textContent = '';
  $('#loginPasswordError').textContent = '';
  let ok = true;
  if(!validEmail(email)){ $('#loginEmailError').textContent = 'Enter a valid email address.'; ok = false; }
  if(!pass){ $('#loginPasswordError').textContent = 'Enter your password.'; ok = false; }
  if(!ok) return;

  const users = getUsers();
  const user = users[email];
  if(!user || user.password !== pass){
    $('#loginPasswordError').textContent = 'Incorrect email or password.';
    toast('Login failed — check your credentials.', 'error');
    return;
  }
  loginAs(email);
});

on($('#demoLoginBtn'), 'click', () => {
  const users = getUsers();
  if(!users['demo@pulse.app']){
    users['demo@pulse.app'] = { name:'Demo User', email:'demo@pulse.app', password:'demo123' };
    saveUsers(users);
    store.set('pulse_profile_demo@pulse.app', {
      name:'Demo User', goal:'muscle', age:27, gender:'male', height:178, weight:76, targetWeight:80,
      activity:1.55, waterGoal:8, onboarded:true
    });
    // seed some demo history so the dashboard feels alive
    const today = new Date();
    const habits = {};
    const water = {};
    for(let i=6;i>=0;i--){
      const key = dateKey(addDays(today, -i));
      water[key] = Math.min(8, 3 + Math.floor(Math.random()*6));
    }
    store.set('pulse_water_demo@pulse.app', water);
    store.set('pulse_weightlog_demo@pulse.app', [
      {date: dateKey(addDays(today,-13)), weight:78.4},
      {date: dateKey(addDays(today,-9)), weight:77.6},
      {date: dateKey(addDays(today,-5)), weight:77.1},
      {date: dateKey(addDays(today,-1)), weight:76.4},
    ]);
  }
  loginAs('demo@pulse.app');
  toast('Signed in with the demo account.', 'success');
});

let pendingRegisteredEmail = null;
let isSubmittingRegister = false; // guards against a double-fired submit (double-click, Enter + click, etc.)

on($('#registerForm'), 'submit', e => {
  e.preventDefault();
  // If this form already submitted a moment ago (e.g. the button was
  // double-clicked, or Enter fired the same instant as a click), ignore
  // the repeat event instead of re-processing it — otherwise the 2nd
  // submit sees the account we JUST created and wrongly flags it as
  // a duplicate, popping the "Account Already Exists" modal open behind
  // the success/welcome modals, where it resurfaces later.
  if(isSubmittingRegister) return;
  isSubmittingRegister = true;
  setTimeout(() => { isSubmittingRegister = false; }, 800);

  const name = $('#regName').value.trim();
  const email = $('#regEmail').value.trim().toLowerCase();
  const pass = $('#regPassword').value;
  $('#regNameError').textContent = '';
  $('#regEmailError').textContent = '';
  $('#regPasswordError').textContent = '';
  let ok = true;
  if(name.length < 2){ $('#regNameError').textContent = 'Enter your full name.'; ok = false; }
  if(!validEmail(email)){ $('#regEmailError').textContent = 'Enter a valid email address.'; ok = false; }
  if(pass.length < 6){ $('#regPasswordError').textContent = 'Use at least 6 characters.'; ok = false; }
  if(!ok) return;

  const users = getUsers();
  // case-insensitive duplicate check (emails are already lowercased above)
  if(users[email]){
    openModal('#dupAccountModal');
    return;
  }

  users[email] = { name, email, password: pass };
  saveUsers(users);
  pendingRegisteredEmail = email;

  // Show registration success screen with the user's real, dynamic name
  const firstName = name.split(' ')[0];
  $('#regSuccessName').textContent = name;
  openModal('#regSuccessModal');
});

on($('#regSuccessContinueBtn'), 'click', () => {
  closeModal('#regSuccessModal');
  const users = getUsers();
  const user = users[pendingRegisteredEmail];
  $('#welcomeEmailTo').textContent = pendingRegisteredEmail;
  $('#welcomeEmailName').textContent = user ? user.name : 'there';
  openModal('#welcomeEmailModal');
});

on($('#welcomeEmailCloseBtn'), 'click', () => finishRegistrationFlow());
on($('#welcomeEmailContinueBtn'), 'click', () => finishRegistrationFlow());

function finishRegistrationFlow(){
  closeModal('#welcomeEmailModal');
  const email = pendingRegisteredEmail;
  pendingRegisteredEmail = null;
  if(email) loginAs(email, true);
}

/* ---------- generic modal open/close helpers ---------- */
function openModal(sel){
  // Close any other modal that might still be open before opening this
  // one, so a stray modal (e.g. left open by a fast double-submit) can
  // never resurface later on top of a different screen.
  $$('.modal-overlay.open').forEach(m => { if(`#${m.id}` !== sel) m.classList.remove('open'); });
  $(sel).classList.add('open');
}
function closeModal(sel){ $(sel).classList.remove('open'); }

on($('#dupSignInBtn'), 'click', () => {
  closeModal('#dupAccountModal');
  switchAuthTab('login');
  const email = $('#regEmail').value.trim();
  if(email) $('#loginEmail').value = email;
});
on($('#dupForgotBtn'), 'click', () => {
  closeModal('#dupAccountModal');
  const email = $('#regEmail').value.trim();
  openForgotPasswordFlow(email);
});

function loginAs(email, isNew=false){
  currentUser = email;
  store.set('pulse_currentUser', email);
  profile = store.get(`pulse_profile_${email}`, null);
  // Always keep profile.name in sync with the account's real registered name —
  // guarantees dynamic greetings everywhere (header, coach, notifications) never fall back to a placeholder.
  const users = getUsers();
  if(profile && users[email] && profile.name !== users[email].name){
    profile.name = users[email].name;
    store.set(`pulse_profile_${email}`, profile);
  }
  $('#authScreen').classList.add('hidden');
  if(!profile || !profile.onboarded){
    startOnboarding();
  } else {
    launchApp();
  }
}

on($('#logoutBtn'), 'click', () => {
  confirmModal('Log out?', 'You can log back in anytime — your data stays saved on this device.', () => {
    currentUser = null; profile = null;
    store.remove('pulse_currentUser');
    closeAiPanel();
    $('#appShell').classList.add('hidden');
    $('#authScreen').classList.remove('hidden');
    $('#loginForm').reset(); $('#registerForm').reset();
    toast('Logged out. See you soon!', 'info', '👋');
  });
});

/* ============================================================
   FORGOT PASSWORD / RESET FLOW (frontend demo — no real email sent)
   ============================================================ */
let fpTargetEmail = null;
let fpDemoCode = null;

function fpShowStage(n){
  ['#fpStage1','#fpStage1b','#fpStage2','#fpStage3','#fpStage4'].forEach(s => $(s).classList.add('hidden'));
  $(`#fpStage${n}`).classList.remove('hidden');
}

function openForgotPasswordFlow(prefillEmail=''){
  fpTargetEmail = null; fpDemoCode = null;
  $('#fpEmail').value = prefillEmail || '';
  $('#fpEmail2').value = prefillEmail || '';
  $('#fpEmailError').textContent = ''; $('#fpEmail2Error').textContent = '';
  $('#fpCodeInput').value = ''; $('#fpCodeError').textContent = '';
  $('#fpNewPassword').value = ''; $('#fpConfirmPassword').value = ''; $('#fpNewPasswordError').textContent = '';
  fpShowStage(1);
  openModal('#forgotPasswordModal');
}
on($('#openForgotPasswordBtn'), 'click', () => openForgotPasswordFlow($('#loginEmail').value.trim()));
on($('#forgotPasswordCloseBtn'), 'click', () => closeModal('#forgotPasswordModal'));
on($('#fpDontKnowPasswordBtn'), 'click', () => fpShowStage('1b'));

function sendDemoResetEmail(email){
  const users = getUsers();
  const user = users[email];
  if(!user){ return false; }
  fpTargetEmail = email;
  fpDemoCode = String(Math.floor(100000 + Math.random()*900000));
  $('#fpEmailTo').textContent = email;
  $('#fpEmailName').textContent = user.name || 'there';
  $('#fpDemoCode').textContent = fpDemoCode;
  fpShowStage(2);
  toast('Demo reset email generated below.', 'info', '📩');
  return true;
}

on($('#fpSendCodeBtn'), 'click', () => {
  const email = $('#fpEmail').value.trim().toLowerCase();
  $('#fpEmailError').textContent = '';
  if(!validEmail(email)){ $('#fpEmailError').textContent = 'Enter a valid email address.'; return; }
  if(!sendDemoResetEmail(email)){ $('#fpEmailError').textContent = 'No FitCoach AI account found with this email.'; }
});
on($('#fpSendResetBtn'), 'click', () => {
  const email = $('#fpEmail2').value.trim().toLowerCase();
  $('#fpEmail2Error').textContent = '';
  if(!validEmail(email)){ $('#fpEmail2Error').textContent = 'Enter a valid email address.'; return; }
  if(!sendDemoResetEmail(email)){ $('#fpEmail2Error').textContent = 'No FitCoach AI account found with this email.'; }
});

on($('#fpVerifyCodeBtn'), 'click', () => {
  const code = $('#fpCodeInput').value.trim();
  $('#fpCodeError').textContent = '';
  if(code !== fpDemoCode){ $('#fpCodeError').textContent = 'Incorrect code. Check the demo email above.'; return; }
  fpShowStage(3);
});

function passwordStrength(pw){
  let score = 0;
  if(pw.length >= 6) score++;
  if(pw.length >= 10) score++;
  if(/[0-9]/.test(pw)) score++;
  if(/[^A-Za-z0-9]/.test(pw) || /[A-Z]/.test(pw)) score++;
  return Math.min(score, 4);
}
on($('#fpNewPassword'), 'input', e => {
  const s = passwordStrength(e.target.value);
  const el = $('#fpStrength');
  const widths = ['6%','30%','55%','80%','100%'];
  const colors = ['var(--coral)','var(--coral)','var(--warning)','var(--blue)','var(--success)'];
  el.style.setProperty('--pw-w', widths[s]);
  el.style.setProperty('--pw-c', colors[s]);
});

on($('#fpUpdatePasswordBtn'), 'click', () => {
  const pw = $('#fpNewPassword').value;
  const confirm = $('#fpConfirmPassword').value;
  $('#fpNewPasswordError').textContent = '';
  if(pw.length < 6){ $('#fpNewPasswordError').textContent = 'Use at least 6 characters.'; return; }
  if(pw !== confirm){ $('#fpNewPasswordError').textContent = 'Passwords do not match.'; return; }
  const users = getUsers();
  if(!users[fpTargetEmail]){ $('#fpNewPasswordError').textContent = 'Something went wrong — try again.'; return; }
  users[fpTargetEmail].password = pw; // only the password changes; all fitness data (pulse_*_email keys) is untouched
  saveUsers(users);
  fpShowStage(4);
});

on($('#fpBackToLoginBtn'), 'click', () => {
  closeModal('#forgotPasswordModal');
  switchAuthTab('login');
  if(fpTargetEmail) $('#loginEmail').value = fpTargetEmail;
  toast('Password updated. Sign in with your new password.', 'success');
});

/* ============================================================
   ONBOARDING
   ============================================================ */
let obStep = 1;
const OB_TOTAL = 4;

function startOnboarding(){
  obStep = 1;
  onboardData.goal = null; onboardData.activity = null;
  $('#onboarding').classList.remove('hidden');
  renderOnboardStep();
}

function renderOnboardStep(){
  $$('.onboarding-step').forEach(s => s.classList.toggle('active', Number(s.dataset.step) === obStep));
  $('#onboardProgressBar').style.width = `${(obStep/OB_TOTAL)*100}%`;
  $('#obBack').style.visibility = obStep === 1 ? 'hidden' : 'visible';
  $('#obNext').innerHTML = obStep === OB_TOTAL ? 'Finish setup <span class="btn-arrow">→</span>' : 'Continue <span class="btn-arrow">→</span>';
  if(obStep === 4) buildOnboardSummary();
}

on($('#goalChoices'), 'click', e => {
  const btn = e.target.closest('.choice-card'); if(!btn) return;
  $$('#goalChoices .choice-card').forEach(c => c.classList.remove('selected'));
  btn.classList.add('selected');
  onboardData.goal = btn.dataset.value;
});
on($('#activityChoices'), 'click', e => {
  const btn = e.target.closest('.choice-card'); if(!btn) return;
  $$('#activityChoices .choice-card').forEach(c => c.classList.remove('selected'));
  btn.classList.add('selected');
  onboardData.activity = btn.dataset.value;
});

function buildOnboardSummary(){
  const age = Number($('#obAge').value) || 25;
  const gender = $('#obGender').value;
  const height = Number($('#obHeight').value) || 175;
  const weight = Number($('#obWeight').value) || 70;
  const activity = Number(onboardData.activity) || 1.375;
  const bmr = calcBMR(gender, weight, height, age);
  const tdee = Math.round(bmr * activity);
  if(!$('#obTargetWeight').value) $('#obTargetWeight').value = weight;
  $('#obSummary').innerHTML = `Estimated maintenance calories: <strong>${tdee} kcal/day</strong><br>Basal metabolic rate: <strong>${Math.round(bmr)} kcal</strong>`;
}

on($('#obNext'), 'click', () => {
  if(obStep === 1 && !onboardData.goal){ toast('Pick a goal to continue.', 'error'); return; }
  if(obStep === 2){
    const age = $('#obAge').value, height = $('#obHeight').value, weight = $('#obWeight').value;
    if(!age || !height || !weight){ toast('Fill in age, height and weight.', 'error'); return; }
  }
  if(obStep === 3 && !onboardData.activity){ toast('Choose your activity level.', 'error'); return; }

  if(obStep < OB_TOTAL){ obStep++; renderOnboardStep(); return; }

  // finish
  const users = getUsers();
  const name = users[currentUser] ? users[currentUser].name : 'Athlete';
  profile = {
    name,
    goal: onboardData.goal,
    age: Number($('#obAge').value),
    gender: $('#obGender').value,
    height: Number($('#obHeight').value),
    weight: Number($('#obWeight').value),
    targetWeight: Number($('#obTargetWeight').value) || Number($('#obWeight').value),
    activity: Number(onboardData.activity),
    waterGoal: Number($('#obWaterGoal').value) || 8,
    onboarded: true
  };
  store.set(`pulse_profile_${currentUser}`, profile);
  // seed weight log with starting weight
  const log = store.get(`pulse_weightlog_${currentUser}`, []);
  if(!log.length){ log.push({date: dateKey(), weight: profile.weight}); store.set(`pulse_weightlog_${currentUser}`, log); }
  $('#onboarding').classList.add('hidden');
  toast('Profile ready. Welcome to FitCoach AI!', 'success', '🎉');
  launchApp();
});

on($('#obBack'), 'click', () => { if(obStep > 1){ obStep--; renderOnboardStep(); } });

/* ============================================================
   APP LAUNCH / VIEW ROUTING
   ============================================================ */
function launchApp(){
  $('#appShell').classList.remove('hidden');
  applyThemeUI();
  const users = getUsers();
  const u = users[currentUser] || { name: profile.name || 'Athlete' };
  $('#userNameLabel').textContent = u.name;
  $('#userGoalLabel').textContent = goalLabel(profile.goal);
  $('#userAvatar').textContent = (u.name || 'U').trim().charAt(0).toUpperCase();
  $('#todayDate').textContent = prettyDate();
  switchView('dashboard');
  renderDashboard();
  renderWorkoutPlans();
  renderDiet();
  renderHabits();
  renderProgress();
  renderAiWelcome();
  renderXpUI();
  renderAchievements();
  checkAchievements();
}

function goalLabel(g){
  return { lose:'Lose weight', muscle:'Build muscle', maintain:'Maintain', endurance:'Endurance' }[g] || 'Getting started';
}

const VIEW_TITLES = {
  dashboard: ['Overview', 'Welcome back'],
  bmi: ['Health check', 'BMI Calculator'],
  calorie: ['Nutrition', 'Calorie Calculator'],
  workout: ['Training', 'Workout Plans'],
  diet: ['Nutrition', 'Your Diet Plan'],
  habits: ['Consistency', 'Habit Tracker'],
  progress: ['Trends', 'Your Progress'],
  settings: ['Account', 'Settings'],
};

function switchView(view){
  $$('.view').forEach(v => v.classList.toggle('active', v.id === `view-${view}`));
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));
  const [eyebrow, title] = VIEW_TITLES[view] || ['', ''];
  $('#headerEyebrow').textContent = eyebrow;
  $('#headerTitle').textContent = view === 'dashboard' ? `Welcome back, ${(profile.name||'').split(' ')[0] || 'there'}` : title;
  closeSidebar();
  window.scrollTo({top:0, behavior:'smooth'});
  if(view === 'settings') fillSettingsForm();
  if(view === 'progress'){ renderWeeklyReport(); renderPersonalRecords(); }
  if(view === 'achievements'){ renderXpUI(); renderAchievements(); renderChallenges(); }
}

on($('#navList'), 'click', e => {
  const item = e.target.closest('.nav-item'); if(!item) return;
  switchView(item.dataset.view);
});
$$('[data-view-link]').forEach(btn => on(btn, 'click', () => switchView(btn.dataset.viewLink)));

/* mobile sidebar */
function openSidebar(){ $('#sidebar').classList.add('open'); $('#sidebarScrim').classList.add('open'); }
function closeSidebar(){ $('#sidebar').classList.remove('open'); $('#sidebarScrim').classList.remove('open'); }
on($('#mobileMenuBtn'), 'click', openSidebar);
on($('#sidebarScrim'), 'click', closeSidebar);

/* ============================================================
   THEME
   ============================================================ */
function applyThemeUI(){
  const theme = store.get('pulse_theme', 'dark');
  document.documentElement.setAttribute('data-theme', theme);
  $('#themeLabel').textContent = theme === 'dark' ? 'Dark mode' : 'Light mode';
}
function toggleTheme(){
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  store.set('pulse_theme', next);
  $('#themeLabel').textContent = next === 'dark' ? 'Dark mode' : 'Light mode';
  renderWeightChart(); // svg gradient/colors depend on theme vars indirectly
}
on($('#themeToggle'), 'click', toggleTheme);
on($('#mobileThemeBtn'), 'click', toggleTheme);
applyThemeUI();

/* ============================================================
   CALCULATIONS: BMI / BMR / TDEE
   ============================================================ */
function calcBMI(weightKg, heightCm){
  const h = heightCm/100;
  return weightKg / (h*h);
}
function bmiCategory(bmi){
  if(bmi < 18.5) return { label:'Underweight', cls:'under', advice:'Consider speaking with a professional about healthy ways to gain weight.' };
  if(bmi < 25) return { label:'Healthy weight', cls:'normal', advice:'Great work — keep up the balanced habits.' };
  if(bmi < 30) return { label:'Overweight', cls:'over', advice:'Small, consistent changes to activity and diet can help you move toward a healthy range.' };
  return { label:'Obese', cls:'obese', advice:'Consider consulting a healthcare professional for a personalized plan.' };
}
function calcBMR(gender, weightKg, heightCm, age){
  // Mifflin-St Jeor
  return gender === 'female'
    ? (10*weightKg + 6.25*heightCm - 5*age - 161)
    : (10*weightKg + 6.25*heightCm - 5*age + 5);
}
function goalMultiplier(goal){ return { lose:0.8, maintain:1, muscle:1.15, endurance:1.05 }[goal] ?? 1; }

/* ============================================================
   RING (SVG progress ring) helper
   ============================================================ */
function ringSVG(percent, color, size=88, stroke=8){
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, percent));
  const offset = c * (1 - clamped);
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle class="ring-bg" cx="${size/2}" cy="${size/2}" r="${r}"></circle>
    <circle class="ring-fg" cx="${size/2}" cy="${size/2}" r="${r}" stroke="${color}"
      stroke-dasharray="${c}" stroke-dashoffset="${offset}"></circle>
  </svg>`;
}

/* ============================================================
   DASHBOARD
   ============================================================ */
function getToday(){ return dateKey(); }

function waterData(){ return store.get(`pulse_water_${currentUser}`, {}); }
function saveWaterData(d){ store.set(`pulse_water_${currentUser}`, d); }
function mealsData(){ return store.get(`pulse_meals_${currentUser}`, {}); }
function saveMealsData(d){ store.set(`pulse_meals_${currentUser}`, d); }
function workoutLogData(){ return store.get(`pulse_workoutlog_${currentUser}`, {}); }
function saveWorkoutLogData(d){ store.set(`pulse_workoutlog_${currentUser}`, d); }
function habitsListData(){
  return store.get(`pulse_habitlist_${currentUser}`, [
    {id:'h1', name:'Drink water first thing'},
    {id:'h2', name:'Sleep 7-8 hours'},
    {id:'h3', name:'Stretch for 5 minutes'},
    {id:'h4', name:'Eat a vegetable with every meal'},
    {id:'h5', name:'No screens 30 min before bed'},
  ]);
}
function saveHabitsListData(d){ store.set(`pulse_habitlist_${currentUser}`, d); }
function habitLogData(){ return store.get(`pulse_habitlog_${currentUser}`, {}); }
function saveHabitLogData(d){ store.set(`pulse_habitlog_${currentUser}`, d); }

function computeStreak(){
  // A day "counts" if at least one habit was completed OR water goal met OR a meal logged OR workout marked done that day.
  const habitLog = habitLogData(), water = waterData(), meals = mealsData(), wLog = workoutLogData();
  let streak = 0, best = 0, running = 0;
  const today = new Date();
  // compute best streak scanning last 60 days chronologically, and current streak backward from today
  const days = [];
  for(let i=59;i>=0;i--) days.push(dateKey(addDays(today, -i)));
  days.forEach(key => {
    const habitsDone = habitLog[key] ? Object.values(habitLog[key]).some(Boolean) : false;
    const waterDone = (water[key] || 0) > 0;
    const mealsDone = (meals[key] || []).length > 0;
    const workoutDone = !!wLog[key];
    const active = habitsDone || waterDone || mealsDone || workoutDone;
    running = active ? running + 1 : 0;
    if(running > best) best = running;
  });
  // current streak: walk backward from today
  for(let i=0;i<60;i++){
    const key = dateKey(addDays(today, -i));
    const habitsDone = habitLog[key] ? Object.values(habitLog[key]).some(Boolean) : false;
    const waterDone = (water[key] || 0) > 0;
    const mealsDone = (meals[key] || []).length > 0;
    const workoutDone = !!wLog[key];
    const active = habitsDone || waterDone || mealsDone || workoutDone;
    if(active) streak++;
    else break;
  }
  return { streak, best };
}

function renderDashboard(){
  const today = getToday();
  const bmr = calcBMR(profile.gender, profile.weight, profile.height, profile.age);
  const tdee = Math.round(bmr * profile.activity * goalMultiplier(profile.goal));

  // stats
  $('#statCalorieTarget').textContent = `${tdee} kcal`;
  const meals = mealsData()[today] || [];
  const loggedCal = meals.reduce((s,m) => s + m.calories, 0);
  $('#statCalorieLogged').textContent = `${loggedCal} kcal`;
  const remaining = tdee - loggedCal;
  $('#statCalorieRemaining').textContent = remaining >= 0 ? `${remaining} kcal remaining` : `${Math.abs(remaining)} kcal over`;

  const bmi = calcBMI(profile.weight, profile.height);
  $('#statBmi').textContent = bmi.toFixed(1);
  $('#statBmiCat').textContent = bmiCategory(bmi).label;

  const activePlanId = store.get(`pulse_activeplan_${currentUser}`, null);
  const plan = WORKOUT_PLANS.find(p => p.id === activePlanId);
  $('#statPlan').textContent = plan ? plan.name : 'None';

  // streak
  const { streak, best } = computeStreak();
  $('#streakCount').textContent = streak;
  $('#streakBest').textContent = best;
  $('#heroHeadline').textContent = streak > 0 ? `${streak}-day streak — keep it going!` : "Let's start today's streak.";
  $('#heroSub').textContent = remaining >= 0
    ? `You have ${remaining} kcal left in today's budget. Log your water and workout to stay on track.`
    : `You're ${Math.abs(remaining)} kcal over today's target — that's okay, focus on tomorrow.`;

  // hero rings
  const waterGlasses = waterData()[today] || 0;
  const waterGoal = profile.waterGoal || 8;
  const habitLog = habitLogData()[today] || {};
  const habitList = habitsListData();
  const habitsDoneCount = habitList.filter(h => habitLog[h.id]).length;
  const caloriesBurned = getTodaysCaloriesBurned();
  $('#heroRings').innerHTML = [
    ringItem(loggedCal/tdee, 'var(--lime)', 'Calories', `${Math.min(100, Math.round(loggedCal/tdee*100))}%`, '🔥'),
    ringItem(waterGlasses/waterGoal, 'var(--blue)', 'Water', `${waterGlasses}/${waterGoal}`, '💧'),
    ringItem(tdee ? caloriesBurned/tdee : 0, 'var(--warning)', 'Burned', `${caloriesBurned}`, '🔥'),
    ringItem(habitList.length ? habitsDoneCount/habitList.length : 0, 'var(--coral)', 'Habits', `${habitsDoneCount}/${habitList.length}`, '✅'),
  ].join('');

  // calories burned label (kcal burned today vs. daily calorie target)
  const burnedLabelEl = $('#workoutCalorieLabel');
  if(burnedLabelEl) burnedLabelEl.textContent = `${caloriesBurned} / ${tdee} kcal burned`;

  renderWaterTracker();
  renderMealTracker();
  renderTodayWorkoutBox();
  renderHabitPreview();
  renderSleepTracker();
  renderStepsTracker();
  renderFitnessScore();
  renderReadiness();
  renderDailyInsight();
  renderNotifications();
  renderXpUI();
}

function ringItem(percent, color, label, valueText, icon){
  return `<div class="ring-item">
    <div class="ring-visual">
      ${ringSVG(percent, color)}
      <div class="ring-center">
        <span class="ring-icon">${icon}</span>
        <span class="ring-value">${valueText}</span>
      </div>
    </div>
    <span class="ring-label">${label}</span>
  </div>`;
}

/* --- water tracker --- */
function renderWaterTracker(){
  const today = getToday();
  const data = waterData();
  const count = data[today] || 0;
  const goal = profile.waterGoal || 8;
  $('#waterGoalLabel').textContent = `${count} / ${goal} glasses`;
  const total = Math.max(goal, count);
  let html = '';
  for(let i=0;i<total;i++){ html += `<div class="water-glass ${i < count ? 'filled' : ''}"></div>`; }
  $('#waterRow').innerHTML = html;
}
on($('#waterPlus'), 'click', e => {
  const today = getToday();
  const data = waterData();
  data[today] = (data[today]||0) + 1;
  saveWaterData(data);
  renderWaterTracker(); renderDashboard();
  awardXP(5, e.clientX, e.clientY);
  if(data[today] === (profile.waterGoal||8)){
    toast('🎉 Hydration Goal Complete! +20 XP', 'success');
    awardXP(20);
  }
  checkAchievements();
});
on($('#waterMinus'), 'click', () => {
  const today = getToday();
  const data = waterData();
  data[today] = Math.max(0, (data[today]||0) - 1);
  saveWaterData(data);
  renderWaterTracker(); renderDashboard();
});

/* --- meal tracker --- */
function renderMealTracker(){
  const today = getToday();
  const data = mealsData();
  const meals = data[today] || [];
  $('#mealCalorieSum').textContent = `${meals.reduce((s,m)=>s+m.calories,0)} kcal`;
  if(!meals.length){
    $('#mealList').innerHTML = `<p class="muted" style="font-size:13px;">No meals logged yet today.</p>`;
    return;
  }
  $('#mealList').innerHTML = meals.map((m, idx) => `
    <div class="meal-item">
      <span>${escapeHtml(m.name)}</span>
      <span style="display:flex; align-items:center; gap:8px;">
        <strong style="font-family:var(--font-mono); font-size:12px;">${m.calories} kcal</strong>
        <button class="meal-remove" data-idx="${idx}" aria-label="Remove meal">✕</button>
      </span>
    </div>
  `).join('');
}
on($('#mealForm'), 'submit', e => {
  e.preventDefault();
  const name = $('#mealName').value.trim();
  const cal = Number($('#mealCalories').value);
  if(!name){ toast('Enter a meal name.', 'error'); return; }
  if(!cal || cal <= 0 || cal > 5000){ toast('Enter a realistic calorie amount.', 'error'); return; }
  const today = getToday();
  const data = mealsData();
  data[today] = data[today] || [];
  data[today].push({ name, calories: cal, time: new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) });
  saveMealsData(data);
  $('#mealForm').reset();
  renderMealTracker(); renderDashboard();
  toast('Meal logged. +10 XP', 'success');
  awardXP(10, e.clientX, e.clientY);
  checkAchievements();
});
on($('#mealList'), 'click', e => {
  const btn = e.target.closest('.meal-remove'); if(!btn) return;
  const today = getToday();
  const data = mealsData();
  data[today].splice(Number(btn.dataset.idx), 1);
  saveMealsData(data);
  renderMealTracker(); renderDashboard();
});

/* --- today's workout box --- */
function renderTodayWorkoutBox(){
  const activePlanId = store.get(`pulse_activeplan_${currentUser}`, null);
  const plan = WORKOUT_PLANS.find(p => p.id === activePlanId);
  const box = $('#todayWorkoutBox');
  if(!plan){
    box.innerHTML = `<p class="muted">No plan selected yet.</p><button class="btn btn-outline btn-sm" data-view-link="workout">Choose a plan</button>`;
    on($('#todayWorkoutBox button'), 'click', () => switchView('workout'));
    return;
  }
  const dayIdx = new Date().getDay(); // 0=Sun
  const todaySchedule = plan.schedule[dayIdx % plan.schedule.length];
  const today = getToday();
  const done = !!workoutLogData()[today];
  const estCal = estimateScheduleCalories(todaySchedule);
  box.innerHTML = `
    <div style="width:100%;">
      <p style="font-weight:700; margin-bottom:6px;">${escapeHtml(todaySchedule.focus)}</p>
      <ul class="workout-today-list">
        ${todaySchedule.exercises.map(ex => `<li><span>${escapeHtml(ex)}</span></li>`).join('')}
      </ul>
      <p class="muted" style="font-size:12px; margin-top:8px;">🔥 ${done ? `${estCal} kcal burned` : `~${estCal} kcal on completion`}</p>
      <button class="btn ${done ? 'btn-outline' : 'btn-primary'} btn-sm btn-block" id="markWorkoutDoneBtn" style="margin-top:12px;">
        ${done ? '✓ Marked complete' : 'Mark as complete'}
      </button>
    </div>`;
  on($('#markWorkoutDoneBtn'), 'click', e => {
    const data = workoutLogData();
    if(data[today]) delete data[today]; else data[today] = true;
    saveWorkoutLogData(data);
    renderTodayWorkoutBox(); renderDashboard();
    if(data[today]){
      toast(`🎉 Workout Complete! +50 XP · ${estCal} kcal burned`, 'success');
      awardXP(50, e.clientX, e.clientY);
      checkAchievements();
    }
  });
}

/* --- habit preview on dashboard --- */
function renderHabitPreview(){
  const today = getToday();
  const list = habitsListData();
  const log = habitLogData()[today] || {};
  const done = list.filter(h => log[h.id]).length;
  $('#habitProgressLabel').textContent = `${done}/${list.length} done`;
  $('#habitPreviewList').innerHTML = list.slice(0,4).map(h => `
    <div class="habit-mini ${log[h.id] ? 'done' : ''}">
      <span class="habit-check ${log[h.id] ? 'on' : ''}"></span>
      <span class="habit-name">${escapeHtml(h.name)}</span>
    </div>`).join('');
}

/* ============================================================
   BMI CALCULATOR
   ============================================================ */
let bmiUnit = 'metric';
on($('#bmiUnitSwitch'), 'click', e => {
  const btn = e.target.closest('button'); if(!btn) return;
  bmiUnit = btn.dataset.unit;
  $$('#bmiUnitSwitch button').forEach(b => b.classList.toggle('active', b === btn));
  $('#bmiMetricFields').classList.toggle('hidden', bmiUnit !== 'metric');
  $('#bmiImperialFields').classList.toggle('hidden', bmiUnit !== 'imperial');
});

on($('#bmiForm'), 'submit', e => {
  e.preventDefault();
  $('#bmiError').textContent = '';
  let weightKg, heightCm;
  if(bmiUnit === 'metric'){
    weightKg = Number($('#bmiWeightKg').value);
    heightCm = Number($('#bmiHeightCm').value);
  } else {
    const lb = Number($('#bmiWeightLb').value);
    const ft = Number($('#bmiHeightFt').value);
    const inch = Number($('#bmiHeightIn').value) || 0;
    weightKg = lb * 0.453592;
    heightCm = (ft*12 + inch) * 2.54;
  }
  if(!weightKg || !heightCm || weightKg <= 0 || heightCm <= 0){
    $('#bmiError').textContent = 'Please fill in valid, positive numbers.';
    return;
  }
  const bmi = calcBMI(weightKg, heightCm);
  const cat = bmiCategory(bmi);
  $('#bmiEmptyState').classList.add('hidden');
  $('#bmiResultBox').classList.remove('hidden');
  $('#bmiValue').textContent = bmi.toFixed(1);
  $('#bmiCategoryBadge').textContent = cat.label;
  $('#bmiCategoryBadge').className = `badge ${cat.cls}`;
  $('#bmiAdvice').textContent = cat.advice;
  const percent = Math.max(0, Math.min(1, (bmi - 15) / (35 - 15)));
  const color = { under:'var(--blue)', normal:'var(--success)', over:'var(--warning)', obese:'var(--coral)' }[cat.cls];
  $('#bmiGauge').innerHTML = ringSVG(percent, color, 140, 12);
  toast('BMI calculated.', 'success');
});

/* ============================================================
   ESTIMATE HEIGHT FROM PHOTO
   ------------------------------------------------------------
   IMPORTANT (dev note): true height-from-photo requires pose
   detection + a real-world size reference in frame — not
   something we can do reliably client-side with vanilla JS.
   This is a realistic, fully-working DEMO pipeline (upload →
   simulated analysis → result) so the feature works end-to-end
   in a hackathon demo. The estimate is a heuristic derived from
   the photo's proportions, clamped to a plausible human height
   range — it is NOT computer vision, and the UI says so clearly.
   ============================================================ */
let heightPhotoState = { dataUrl:null, naturalW:0, naturalH:0, fileSize:0 };

function openHeightPhotoModal(){
  resetHeightPhotoModal();
  $('#heightPhotoModal').classList.add('open');
}
function closeHeightPhotoModal(){
  $('#heightPhotoModal').classList.remove('open');
}
function resetHeightPhotoModal(){
  heightPhotoState = { dataUrl:null, naturalW:0, naturalH:0, fileSize:0 };
  $('#heightPhotoInput').value = '';
  $('#heightPhotoError').textContent = '';
  $('#dropzoneEmpty').classList.remove('hidden');
  $('#dropzonePreview').classList.add('hidden');
  $('#dropzonePreview').src = '';
  $('#heightPhotoAnalyzeBtn').disabled = true;
  $('#heightPhotoUploadStage').classList.remove('hidden');
  $('#heightPhotoAnalyzingStage').classList.add('hidden');
  $('#heightPhotoResultStage').classList.add('hidden');
}

on($('#openHeightPhotoBtn'), 'click', openHeightPhotoModal);
on($('#heightPhotoCloseBtn'), 'click', closeHeightPhotoModal);
on($('#heightPhotoModal'), 'click', e => { if(e.target.id === 'heightPhotoModal') closeHeightPhotoModal(); });

/* upload via click */
on($('#heightPhotoInput'), 'change', e => handlePhotoFile(e.target.files[0]));

/* drag & drop */
const dz = $('#dropzone');
['dragenter','dragover'].forEach(ev => on(dz, ev, e => { e.preventDefault(); dz.classList.add('drag-over'); }));
['dragleave','drop'].forEach(ev => on(dz, ev, e => { e.preventDefault(); dz.classList.remove('drag-over'); }));
on(dz, 'drop', e => { const f = e.dataTransfer.files[0]; if(f) handlePhotoFile(f); });

function handlePhotoFile(file){
  $('#heightPhotoError').textContent = '';
  if(!file) return;
  if(!/^image\/(png|jpeg|jpg|webp)$/.test(file.type)){
    $('#heightPhotoError').textContent = 'Please upload a JPG, PNG or WEBP image.';
    return;
  }
  if(file.size > 8 * 1024 * 1024){
    $('#heightPhotoError').textContent = 'Image is too large — please use a file under 8MB.';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      heightPhotoState = { dataUrl: reader.result, naturalW: img.naturalWidth, naturalH: img.naturalHeight, fileSize: file.size };
      $('#dropzonePreview').src = reader.result;
      $('#dropzonePreview').classList.remove('hidden');
      $('#dropzoneEmpty').classList.add('hidden');
      $('#heightPhotoAnalyzeBtn').disabled = false;
    };
    img.onerror = () => { $('#heightPhotoError').textContent = 'Could not read that image — please try another file.'; };
    img.src = reader.result;
  };
  reader.onerror = () => { $('#heightPhotoError').textContent = 'Something went wrong reading the file. Please try again.'; };
  reader.readAsDataURL(file);
}

on($('#heightPhotoRemoveBtn'), 'click', resetHeightPhotoModal);

on($('#heightPhotoAnalyzeBtn'), 'click', () => {
  if(!heightPhotoState.dataUrl){ $('#heightPhotoError').textContent = 'Upload a photo first.'; return; }
  $('#heightPhotoUploadStage').classList.add('hidden');
  $('#heightPhotoAnalyzingStage').classList.remove('hidden');
  runFakeAnalysis();
});

function runFakeAnalysis(){
  const steps = ['Detecting body outline…', 'Locating head-to-foot span…', 'Checking for a size reference…', 'Estimating proportions…'];
  $('#analyzingSteps').innerHTML = steps.map((s,i) => `<div class="analyzing-step" data-i="${i}"><span class="dot"></span>${s}</div>`).join('');
  let i = 0;
  $('#analyzingStatus').textContent = steps[0];
  const interval = setInterval(() => {
    const stepEl = $(`.analyzing-step[data-i="${i}"]`);
    if(stepEl) stepEl.classList.add('done');
    i++;
    if(i < steps.length){
      $('#analyzingStatus').textContent = steps[i];
    } else {
      clearInterval(interval);
      setTimeout(showHeightEstimateResult, 350);
    }
  }, 550);
}

function showHeightEstimateResult(){
  const estimate = estimateHeightFromPhoto();
  $('#heightPhotoAnalyzingStage').classList.add('hidden');
  $('#heightPhotoResultStage').classList.remove('hidden');
  $('#heightPhotoResultValue').textContent = `${estimate.cm} cm  (${estimate.ft}' ${estimate.inch}")`;
  $('#heightPhotoConfidence').textContent = `${estimate.confidence} confidence`;
  $('#heightPhotoConfidence').className = `badge ${estimate.confidence === 'Low' ? 'obese' : 'over'}`;
  $('#heightPhotoResultStage').dataset.estimateCm = estimate.cm;
}

/* Heuristic (demo) estimate — NOT real computer vision.
   Uses the photo's aspect ratio + age/gender inputs to produce a
   plausible, image-specific height, clamped to a realistic range. */
function estimateHeightFromPhoto(){
  const { naturalW, naturalH, fileSize } = heightPhotoState;
  const aspect = naturalH / Math.max(1, naturalW); // taller photo = larger ratio
  // map aspect ratio (roughly 1.2 - 2.6 for typical full-body shots) to a 155-193cm range
  const clampedAspect = Math.max(1.1, Math.min(2.8, aspect));
  let base = 155 + ((clampedAspect - 1.1) / (2.8 - 1.1)) * (193 - 155);

  const gender = $('#heightPhotoGender').value;
  if(gender === 'male') base += 4;
  if(gender === 'female') base -= 3;

  const age = Number($('#heightPhotoAge').value);
  if(age && age < 18){ base -= (18 - age) * 1.5; }

  // deterministic small jitter so the same photo gives the same result
  const seed = (fileSize % 97) / 97; // 0..1
  base += (seed - 0.5) * 6;

  const cm = Math.round(Math.max(120, Math.min(210, base)));
  const totalInches = cm / 2.54;
  const ft = Math.floor(totalInches / 12);
  const inch = Math.round(totalInches % 12);
  const confidence = (naturalW >= 600 && naturalH >= 800) ? 'Medium' : 'Low';
  return { cm, ft, inch, confidence };
}

on($('#heightPhotoRetryBtn'), 'click', () => {
  resetHeightPhotoModal();
});

on($('#heightPhotoUseBtn'), 'click', () => {
  const cm = Number($('#heightPhotoResultStage').dataset.estimateCm);
  if(!cm) return;
  if(bmiUnit === 'metric'){
    $('#bmiHeightCm').value = cm;
  } else {
    const totalInches = cm / 2.54;
    $('#bmiHeightFt').value = Math.floor(totalInches / 12);
    $('#bmiHeightIn').value = Math.round(totalInches % 12);
  }
  $('#heightEstimateBadge').classList.remove('hidden');
  closeHeightPhotoModal();
  toast('Estimated height applied — feel free to adjust it.', 'info', '📷');
});

/* if the user edits height manually afterwards, the "estimated" badge no longer applies */
['#bmiHeightCm','#bmiHeightFt','#bmiHeightIn'].forEach(sel => {
  on($(sel), 'input', () => $('#heightEstimateBadge').classList.add('hidden'));
});

/* ============================================================
   CALORIE CALCULATOR
   ============================================================ */
on($('#calorieForm'), 'submit', e => {
  e.preventDefault();
  const age = Number($('#calAge').value), gender = $('#calGender').value;
  const weight = Number($('#calWeight').value), height = Number($('#calHeight').value);
  const activity = Number($('#calActivity').value), goal = $('#calGoal').value;
  if(!age || !weight || !height){ toast('Fill in all fields with valid numbers.', 'error'); return; }
  const bmr = calcBMR(gender, weight, height, age);
  const tdee = Math.round(bmr * activity * goalMultiplier(goal));
  $('#calorieEmptyState').classList.add('hidden');
  $('#calorieResultBox').classList.remove('hidden');
  $('#calorieTdee').textContent = `${tdee} kcal`;
  $('#calorieBmr').textContent = Math.round(bmr);

  const protein = Math.round((tdee * 0.30) / 4);
  const carbs = Math.round((tdee * 0.40) / 4);
  const fat = Math.round((tdee * 0.30) / 9);
  const macros = [
    { name:'Protein', grams: protein, color:'var(--lime)', pct: 30 },
    { name:'Carbs', grams: carbs, color:'var(--blue)', pct: 40 },
    { name:'Fat', grams: fat, color:'var(--coral)', pct: 30 },
  ];
  $('#macroBars').innerHTML = macros.map(m => `
    <div class="macro-row">
      <span class="macro-name">${m.name}</span>
      <div class="macro-track"><div class="macro-fill" style="width:${m.pct}%; background:${m.color};"></div></div>
      <span class="macro-val">${m.grams} g</span>
    </div>`).join('');
  toast('Calorie targets calculated.', 'success');
});

/* ============================================================
   WORKOUT PLANS
   ============================================================ */
const WORKOUT_PLANS = [
  { id:'lose-1', name:'Fat Burn Circuit', goal:'lose', level:'Beginner', days:4, duration:'35 min',
    schedule:[
      {focus:'Full-body HIIT', exercises:['Jumping jacks – 3x40s','Bodyweight squats – 3x15','Mountain climbers – 3x30s','Rest & stretch']},
      {focus:'Active recovery', exercises:['20 min brisk walk','Mobility stretching']},
      {focus:'Lower body burn', exercises:['Lunges – 3x12/leg','Glute bridges – 3x15','Jump rope – 3x1min']},
      {focus:'Core & cardio', exercises:['Plank – 3x40s','Bicycle crunches – 3x20','Burpees – 3x10']},
      {focus:'Upper body + cardio', exercises:['Push-ups – 3x12','Shoulder taps – 3x20','Jog in place – 3x1min']},
      {focus:'Rest day', exercises:['Light stretching','Hydrate well']},
      {focus:'Full-body finisher', exercises:['Circuit: squat, push-up, plank – 4 rounds']},
    ]},
  { id:'muscle-1', name:'Strength Builder', goal:'muscle', level:'Intermediate', days:5, duration:'50 min',
    schedule:[
      {focus:'Push day', exercises:['Bench press – 4x8','Overhead press – 3x10','Tricep dips – 3x12']},
      {focus:'Pull day', exercises:['Pull-ups – 4x8','Barbell rows – 3x10','Bicep curls – 3x12']},
      {focus:'Leg day', exercises:['Back squats – 4x8','Romanian deadlifts – 3x10','Calf raises – 3x15']},
      {focus:'Rest / mobility', exercises:['Foam rolling','Light walk']},
      {focus:'Upper body volume', exercises:['Incline press – 3x10','Lat pulldown – 3x10','Lateral raises – 3x12']},
      {focus:'Lower body volume', exercises:['Front squats – 3x8','Hip thrusts – 3x10','Leg curls – 3x12']},
      {focus:'Rest day', exercises:['Stretch & recover']},
    ]},
  { id:'maintain-1', name:'Balanced Routine', goal:'maintain', level:'All levels', days:3, duration:'40 min',
    schedule:[
      {focus:'Full body strength', exercises:['Squats – 3x12','Push-ups – 3x12','Rows – 3x12']},
      {focus:'Cardio & core', exercises:['30 min steady cardio','Plank – 3x45s']},
      {focus:'Rest / walk', exercises:['20-30 min walk']},
      {focus:'Full body strength', exercises:['Deadlifts – 3x10','Overhead press – 3x10','Lunges – 3x12']},
      {focus:'Mobility & flexibility', exercises:['Full body stretch routine – 20 min']},
      {focus:'Rest day', exercises:['Light activity of your choice']},
      {focus:'Active recovery', exercises:['Yoga or swimming – 30 min']},
    ]},
  { id:'endurance-1', name:'Cardio Endurance', goal:'endurance', level:'Intermediate', days:5, duration:'45 min',
    schedule:[
      {focus:'Interval run', exercises:['5 min warm-up','6x2min fast / 2min easy','5 min cool-down']},
      {focus:'Cross-training', exercises:['Cycling or swimming – 30 min steady state']},
      {focus:'Tempo run', exercises:['20 min at moderate-hard pace']},
      {focus:'Strength for runners', exercises:['Bodyweight squats – 3x15','Step-ups – 3x12','Core circuit – 10 min']},
      {focus:'Long steady run', exercises:['35-45 min easy pace']},
      {focus:'Rest day', exercises:['Stretch & foam roll']},
      {focus:'Recovery jog', exercises:['15-20 min very easy pace']},
    ]},
];

/* ============================================================
   WORKOUT CALORIE ESTIMATION
   ------------------------------------------------------------
   Estimates calories burned for a scheduled workout day based on
   the exercises listed for that day. Drives the "Calories Burned"
   ring and label on the Dashboard once the user marks today's
   workout as complete (see renderDashboard / renderTodayWorkoutBox).
   ============================================================ */
const EXERCISE_CAL_RULES = [
  { match:/jump(ing)?\s*rope/i, perMin:15 },
  { match:/jumping jacks?/i,    perMin:12 },
  { match:/burpee/i,            perRep:1.0 },
  { match:/mountain climber/i,  perMin:12 },
  { match:/\b(run|jog|sprint)/i, perMin:10 },
  { match:/walk/i,              perMin:4 },
  { match:/cycl|bike/i,         perMin:8 },
  { match:/swim/i,              perMin:9 },
  { match:/yoga/i,              perMin:3 },
  { match:/squat|lunge/i,       perRep:0.5 },
  { match:/push-?up/i,          perRep:0.4 },
  { match:/pull-?up/i,          perRep:0.7 },
  { match:/plank/i,             perMin:5 },
  { match:/crunch|sit-?up/i,    perRep:0.2 },
  { match:/press|row|curl|deadlift|thrust|raise|dip|calf/i, perRep:0.4 },
  { match:/circuit/i,           perMin:10 },
  { match:/cardio/i,            perMin:10 },
  { match:/stretch|mobility|foam roll|recover|rest|hydrate/i, perMin:2 },
];
const DEFAULT_CAL_PER_MIN = 6;
const DEFAULT_CAL_PER_REP = 0.25;

function parseExerciseQuantity(str){
  let minutes = 0, reps = 0;
  let m = str.match(/(\d+)\s*x\s*(\d+)\s*s(ec)?\b/i);
  if(m) minutes += (Number(m[1]) * Number(m[2])) / 60;
  m = str.match(/(\d+)\s*x\s*(\d+)\s*min/i);
  if(m) minutes += Number(m[1]) * Number(m[2]);
  if(!minutes){
    m = str.match(/(\d+)(?:-(\d+))?\s*min/i);
    if(m) minutes += Number(m[2] || m[1]);
  }
  m = str.match(/(\d+)\s*x\s*(\d+)(?!\s*(s|sec|min))/i);
  if(m) reps += Number(m[1]) * Number(m[2]);
  return { minutes, reps };
}

function estimateExerciseCalories(str){
  const { minutes, reps } = parseExerciseQuantity(str);
  const rule = EXERCISE_CAL_RULES.find(r => r.match.test(str));
  if(rule){
    if(rule.perMin) return Math.round((minutes || (reps ? 0 : 3)) * rule.perMin);
    if(rule.perRep) return Math.round((reps || (minutes ? minutes*10 : 10)) * rule.perRep);
  }
  if(minutes) return Math.round(minutes * DEFAULT_CAL_PER_MIN);
  if(reps) return Math.round(reps * DEFAULT_CAL_PER_REP);
  return 15;
}

function estimateScheduleCalories(schedule){
  if(!schedule || !schedule.exercises || !schedule.exercises.length) return 0;
  return schedule.exercises.reduce((sum, ex) => sum + estimateExerciseCalories(ex), 0);
}

// Today's scheduled workout for the user's active plan (or nulls if none selected).
function getTodaysScheduleAndPlan(){
  const activePlanId = store.get(`pulse_activeplan_${currentUser}`, null);
  const plan = WORKOUT_PLANS.find(p => p.id === activePlanId);
  if(!plan) return { plan:null, schedule:null };
  const dayIdx = new Date().getDay();
  const schedule = plan.schedule[dayIdx % plan.schedule.length];
  return { plan, schedule };
}

// Estimated calorie burn for today's scheduled workout (0 if no plan selected).
function getTodaysWorkoutCalorieEstimate(){
  const { schedule } = getTodaysScheduleAndPlan();
  return estimateScheduleCalories(schedule);
}

// Calories actually burned today = the estimate, but only counted once the
// workout has been marked complete. workoutLogData() is the same per-day
// boolean flag the app already uses for streaks/achievements, so toggling
// "Mark as complete" on/off can never double-count calories, and the value
// naturally resets each day (keyed by dateKey()) and stays scoped to
// currentUser, matching the existing storage architecture.
function getTodaysCaloriesBurned(){
  const today = getToday();
  const done = !!workoutLogData()[today];
  return done ? getTodaysWorkoutCalorieEstimate() : 0;
}

function renderWorkoutPlans(filter='all'){
  const activePlanId = store.get(`pulse_activeplan_${currentUser}`, null);
  const list = WORKOUT_PLANS.filter(p => filter === 'all' || p.goal === filter);
  $('#workoutPlanGrid').innerHTML = list.map(p => `
    <div class="plan-card ${p.id === activePlanId ? 'active-plan' : ''}">
      <span class="plan-tag">${goalLabel(p.goal)}</span>
      <h4>${p.name}</h4>
      <div class="plan-meta"><span>📅 ${p.days}x / week</span><span>⏱ ${p.duration}</span><span>${p.level}</span></div>
      <button class="btn ${p.id === activePlanId ? 'btn-outline' : 'btn-primary'} btn-sm btn-block" data-plan="${p.id}">
        ${p.id === activePlanId ? '✓ Selected' : 'Select plan'}
      </button>
    </div>
  `).join('') || `<div class="card"><p class="muted">No plans match this filter.</p></div>`;
  renderActivePlanSchedule();
}

function renderActivePlanSchedule(){
  const activePlanId = store.get(`pulse_activeplan_${currentUser}`, null);
  const plan = WORKOUT_PLANS.find(p => p.id === activePlanId);
  const box = $('#activePlanSchedule');
  if(!plan){ box.innerHTML = ''; return; }
  const dayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  box.innerHTML = `<h3 style="margin-bottom:14px;">${plan.name} — weekly schedule</h3>
    <div class="plan-grid">
    ${plan.schedule.map((s,i) => `
      <div class="plan-card" style="background:var(--surface-2);">
        <span class="plan-tag">${dayNames[i % 7]}</span>
        <h4 style="font-size:14px;">${escapeHtml(s.focus)}</h4>
        <ul class="plan-days">${s.exercises.map(ex => `<li>${escapeHtml(ex)}</li>`).join('')}</ul>
      </div>`).join('')}
    </div>`;
}

on($('#workoutFilter'), 'click', e => {
  const chip = e.target.closest('.chip'); if(!chip) return;
  $$('#workoutFilter .chip').forEach(c => c.classList.toggle('active', c === chip));
  renderWorkoutPlans(chip.dataset.filter);
});
on($('#workoutPlanGrid'), 'click', e => {
  const btn = e.target.closest('button[data-plan]'); if(!btn) return;
  const current = store.get(`pulse_activeplan_${currentUser}`, null);
  const newId = current === btn.dataset.plan ? null : btn.dataset.plan;
  store.set(`pulse_activeplan_${currentUser}`, newId);
  renderWorkoutPlans($('#workoutFilter .chip.active')?.dataset.filter || 'all');
  renderDashboard();
  toast(newId ? 'Workout plan selected.' : 'Plan removed.', 'success');
});

/* ============================================================
   DIET PLAN (generated from goal + calorie target)
   ============================================================ */
const DIET_FOODS = {
  lose:{
    breakfast:['Greek yogurt with berries','Veggie egg white omelette','Oatmeal with cinnamon'],
    lunch:['Grilled chicken salad','Quinoa & roasted veggie bowl','Turkey lettuce wraps'],
    dinner:['Baked salmon with broccoli','Stir-fried tofu & vegetables','Grilled fish with asparagus'],
    snack:['Apple with almond butter','Handful of mixed nuts','Cucumber & hummus'],
  },
  muscle:{
    breakfast:['Protein oats with banana','4-egg omelette with spinach','Cottage cheese & granola'],
    lunch:['Chicken breast, rice & beans','Beef stir-fry with brown rice','Salmon & sweet potato'],
    dinner:['Steak with roasted potatoes','Grilled chicken thighs & quinoa','Turkey meatballs & pasta'],
    snack:['Protein shake','Greek yogurt with honey','Peanut butter toast'],
  },
  maintain:{
    breakfast:['Whole grain toast & eggs','Smoothie bowl','Overnight oats'],
    lunch:['Mediterranean bowl','Grilled chicken wrap','Veggie & bean chili'],
    dinner:['Baked cod with rice','Vegetable curry with tofu','Lean beef tacos'],
    snack:['Fruit salad','Trail mix','Rice cakes with avocado'],
  },
  endurance:{
    breakfast:['Banana pancakes','Peanut butter oatmeal','Whole grain cereal with milk'],
    lunch:['Pasta with lean protein','Brown rice & grilled chicken','Sweet potato & black bean bowl'],
    dinner:['Whole wheat pasta primavera','Grilled chicken & couscous','Rice bowl with veggies & tofu'],
    snack:['Dates & almonds','Energy bar','Banana with honey'],
  },
};

function renderDiet(){
  const bmr = calcBMR(profile.gender, profile.weight, profile.height, profile.age);
  const tdee = Math.round(bmr * profile.activity * goalMultiplier(profile.goal));
  const foods = DIET_FOODS[profile.goal] || DIET_FOODS.maintain;
  const split = { breakfast:0.25, lunch:0.35, dinner:0.30, snack:0.10 };
  const meals = [
    { key:'breakfast', title:'🌅 Breakfast', options: foods.breakfast },
    { key:'lunch', title:'☀️ Lunch', options: foods.lunch },
    { key:'dinner', title:'🌙 Dinner', options: foods.dinner },
    { key:'snack', title:'🍎 Snacks', options: foods.snack },
  ];
  $('#dietGrid').innerHTML = meals.map(m => {
    const cals = Math.round(tdee * split[m.key]);
    return `<div class="diet-card">
      <h4>${m.title}</h4>
      <span class="cals">~${cals} kcal</span>
      <ul>${m.options.map(o => `<li>${o}</li>`).join('')}</ul>
    </div>`;
  }).join('');
}

/* ============================================================
   HABIT TRACKER
   ============================================================ */
function renderHabits(){
  const today = getToday();
  const list = habitsListData();
  const log = habitLogData();
  const todayLog = log[today] || {};
  const done = list.filter(h => todayLog[h.id]).length;

  $('#habitFullProgressLabel').textContent = `${done}/${list.length} done`;
  $('#habitProgressFill').style.width = list.length ? `${(done/list.length)*100}%` : '0%';

  $('#habitList').innerHTML = list.map(h => `
    <div class="habit-row ${todayLog[h.id] ? 'done' : ''}" data-id="${h.id}">
      <span class="habit-checkbox ${todayLog[h.id] ? 'on' : ''}">${todayLog[h.id] ? '✓' : ''}</span>
      <span class="name">${escapeHtml(h.name)}</span>
      <button class="habit-remove" data-remove="${h.id}" aria-label="Delete habit">✕</button>
    </div>`).join('');

  renderWeekHeatmap();
}

on($('#habitList'), 'click', e => {
  const removeBtn = e.target.closest('[data-remove]');
  if(removeBtn){
    const list = habitsListData().filter(h => h.id !== removeBtn.dataset.remove);
    saveHabitsListData(list);
    renderHabits(); renderHabitPreview(); renderDashboard();
    return;
  }
  const row = e.target.closest('.habit-row'); if(!row) return;
  const today = getToday();
  const log = habitLogData();
  log[today] = log[today] || {};
  const turningOn = !log[today][row.dataset.id];
  log[today][row.dataset.id] = turningOn;
  saveHabitLogData(log);
  renderHabits(); renderHabitPreview(); renderDashboard();
  if(turningOn){ awardXP(15, e.clientX, e.clientY); checkAchievements(); }
});

on($('#customHabitForm'), 'submit', e => {
  e.preventDefault();
  const name = $('#customHabitName').value.trim();
  if(!name){ toast('Enter a habit name.', 'error'); return; }
  const list = habitsListData();
  if(list.some(h => h.name.toLowerCase() === name.toLowerCase())){ toast('That habit already exists.', 'error'); return; }
  list.push({ id: 'h' + Date.now(), name });
  saveHabitsListData(list);
  $('#customHabitForm').reset();
  renderHabits(); renderHabitPreview(); renderDashboard();
  toast('Habit added.', 'success');
});

function renderWeekHeatmap(){
  const list = habitsListData();
  const log = habitLogData();
  const today = new Date();
  const days = [];
  for(let i=6;i>=0;i--) days.push(addDays(today, -i));
  $('#weekHeatmap').innerHTML = days.map(d => {
    const key = dateKey(d);
    const dayLog = log[key] || {};
    const doneCount = list.length ? list.filter(h => dayLog[h.id]).length / list.length : 0;
    const opacity = doneCount === 0 ? 0.12 : 0.25 + doneCount * 0.75;
    const label = d.toLocaleDateString(undefined, { weekday:'narrow' });
    return `<div class="heat-day">
      <div class="heat-cell" style="background:rgba(198,241,53,${opacity.toFixed(2)}); border-color:${doneCount>0?'var(--lime)':'var(--border)'};"></div>
      <span class="heat-label">${label}</span>
    </div>`;
  }).join('');
}

/* ============================================================
   PROGRESS / WEIGHT LOG / CHART
   ============================================================ */
function weightLog(){ return store.get(`pulse_weightlog_${currentUser}`, []); }
function saveWeightLog(l){ store.set(`pulse_weightlog_${currentUser}`, l); }

function renderProgress(){
  const log = weightLog().slice().sort((a,b) => a.date.localeCompare(b.date));
  const { best } = computeStreak();
  $('#progStart').textContent = log.length ? `${log[0].weight} kg` : `${profile.weight} kg`;
  $('#progCurrent').textContent = log.length ? `${log[log.length-1].weight} kg` : `${profile.weight} kg`;
  $('#progTarget').textContent = `${profile.targetWeight} kg`;
  $('#progStreak').textContent = `${best} days`;
  renderWeightChart();
}

on($('#weightLogForm'), 'submit', e => {
  e.preventDefault();
  const val = Number($('#weightLogInput').value);
  if(!val || val <= 0 || val > 400){ toast('Enter a realistic weight in kg.', 'error'); return; }
  const log = weightLog();
  const today = getToday();
  const existingIdx = log.findIndex(l => l.date === today);
  if(existingIdx > -1) log[existingIdx].weight = val; else log.push({date: today, weight: val});
  saveWeightLog(log);
  profile.weight = val;
  store.set(`pulse_profile_${currentUser}`, profile);
  $('#weightLogForm').reset();
  renderProgress(); renderDashboard();
  toast('Weight logged.', 'success');
});

function renderWeightChart(){
  const log = weightLog().slice().sort((a,b) => a.date.localeCompare(b.date)).slice(-14);
  const container = $('#weightChart');
  if(log.length < 2){
    container.innerHTML = `<div class="chart-empty">Log at least two entries to see your trend line.</div>`;
    return;
  }
  const w = 560, h = 200, pad = 28;
  const weights = log.map(l => l.weight);
  const min = Math.min(...weights) - 1, max = Math.max(...weights) + 1;
  const xStep = (w - pad*2) / (log.length - 1);
  const points = log.map((l,i) => {
    const x = pad + i*xStep;
    const y = h - pad - ((l.weight - min)/(max-min)) * (h - pad*2);
    return [x,y];
  });
  const linePath = points.map((p,i) => (i===0?'M':'L') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const areaPath = linePath + ` L${points[points.length-1][0].toFixed(1)} ${h-pad} L${points[0][0].toFixed(1)} ${h-pad} Z`;
  container.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <defs><linearGradient id="weightGradient" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="var(--lime)" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="var(--lime)" stop-opacity="0"/>
    </linearGradient></defs>
    <path class="area" d="${areaPath}"></path>
    <path class="line" d="${linePath}"></path>
    ${points.map(p => `<circle class="dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4"></circle>`).join('')}
  </svg>`;
}

/* export data */
on($('#exportBtn'), 'click', () => {
  const payload = {
    profile,
    water: waterData(),
    meals: mealsData(),
    workoutLog: workoutLogData(),
    habits: habitsListData(),
    habitLog: habitLogData(),
    weightLog: weightLog(),
    exportedAt: new Date().toISOString(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type:'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'fitcoach-ai-fitness-data.json';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  toast('Data exported.', 'success');
});

/* ============================================================
   SETTINGS
   ============================================================ */
function fillSettingsForm(){
  $('#setName').value = profile.name || '';
  $('#setGoal').value = profile.goal;
  $('#setWaterGoal').value = profile.waterGoal;
}
on($('#settingsForm'), 'submit', e => {
  e.preventDefault();
  const name = $('#setName').value.trim();
  if(!name){ toast('Name cannot be empty.', 'error'); return; }
  profile.name = name;
  profile.goal = $('#setGoal').value;
  profile.waterGoal = Math.max(1, Number($('#setWaterGoal').value) || 8);
  store.set(`pulse_profile_${currentUser}`, profile);
  const users = getUsers();
  if(users[currentUser]){ users[currentUser].name = name; saveUsers(users); }
  $('#userNameLabel').textContent = name;
  $('#userGoalLabel').textContent = goalLabel(profile.goal);
  $('#userAvatar').textContent = name.charAt(0).toUpperCase();
  renderDashboard(); renderDiet();
  toast('Settings saved.', 'success');
});

on($('#settingsThemeBtn'), 'click', toggleTheme);

on($('#resetDataBtn'), 'click', () => {
  confirmModal('Reset all data?', 'This permanently deletes your trackers, habits, weight log and chat history on this device.', () => {
    ['water','meals','workoutlog','habitlist','habitlog','weightlog','activeplan','chat','xp','achievements','sleep','steps','notifread','personalrecords']
      .forEach(k => store.remove(`pulse_${k}_${currentUser}`));
    toast('All data has been reset.', 'success');
    renderDashboard(); renderHabits(); renderProgress();
    renderAiWelcome(true);
    renderXpUI(); renderAchievements();
  });
});

/* ============================================================
   AI ASSISTANT (rule-based mock)
   ============================================================ */
function chatHistory(){ return store.get(`pulse_chat_${currentUser}`, []); }
function saveChatHistory(h){ store.set(`pulse_chat_${currentUser}`, h); }

const AI_SUGGESTIONS = [
  "What's my BMI category?",
  "Give me a healthy dinner idea",
  "How much water should I drink?",
  "Motivate me 💪",
];

function openAiPanel(){ $('#aiPanel').classList.add('open'); $('#aiInput').focus(); }
function closeAiPanel(){ $('#aiPanel').classList.remove('open'); }
on($('#aiFab'), 'click', () => $('#aiPanel').classList.contains('open') ? closeAiPanel() : openAiPanel());
on($('#aiCloseBtn'), 'click', closeAiPanel);

function renderAiWelcome(force=false){
  const history = chatHistory();
  if(history.length && !force){ renderChatMessages(); return; }
  const welcome = [{ role:'bot', text:`Hi ${(profile?.name||'there').split(' ')[0]}! I'm your FitCoach AI Coach 👋 Ask me about your BMI, calories, workouts, diet or just say hi.` }];
  saveChatHistory(welcome);
  renderChatMessages();
}

function renderChatMessages(){
  const history = chatHistory();
  $('#aiMessages').innerHTML = history.map(m => `<div class="ai-msg ${m.role === 'bot' ? 'bot' : 'user'}">${escapeHtml(m.text)}</div>`).join('');
  $('#aiSuggestions').innerHTML = AI_SUGGESTIONS.map(s => `<button class="ai-suggest-chip" type="button">${s}</button>`).join('');
  $('#aiMessages').scrollTop = $('#aiMessages').scrollHeight;
}

on($('#aiSuggestions'), 'click', e => {
  const chip = e.target.closest('.ai-suggest-chip'); if(!chip) return;
  sendAiMessage(chip.textContent);
});
on($('#aiForm'), 'submit', e => {
  e.preventDefault();
  const val = $('#aiInput').value.trim();
  if(!val) return;
  $('#aiInput').value = '';
  sendAiMessage(val);
});
on($('#aiClearBtn'), 'click', () => {
  confirmModal('Clear conversation?', 'This will remove your chat history with your FitCoach AI Coach.', () => {
    renderAiWelcome(true);
    toast('Conversation cleared.', 'info');
  });
});

function sendAiMessage(text){
  const history = chatHistory();
  history.push({ role:'user', text });
  saveChatHistory(history);
  renderChatMessages();

  // typing indicator
  const messagesEl = $('#aiMessages');
  const typingEl = document.createElement('div');
  typingEl.className = 'ai-typing';
  typingEl.innerHTML = '<span></span><span></span><span></span>';
  messagesEl.appendChild(typingEl);
  messagesEl.scrollTop = messagesEl.scrollHeight;

  const delay = 500 + Math.random()*500;
  setTimeout(() => {
    typingEl.remove();
    const reply = getAiReply(text);
    const h = chatHistory();
    h.push({ role:'bot', text: reply });
    saveChatHistory(h);
    renderChatMessages();
  }, delay);
}

function getAiReply(raw){
  const text = raw.toLowerCase();
  const bmi = calcBMI(profile.weight, profile.height);
  const bmr = calcBMR(profile.gender, profile.weight, profile.height, profile.age);
  const tdee = Math.round(bmr * profile.activity * goalMultiplier(profile.goal));

  if(/\bbmi\b/.test(text)){
    const cat = bmiCategory(bmi);
    return `Your current BMI is ${bmi.toFixed(1)}, which falls in the "${cat.label}" range. ${cat.advice}`;
  }
  if(/calor(ie|y)|tdee|maintenance/.test(text)){
    return `Based on your profile, your estimated daily target is around ${tdee} kcal (BMR ≈ ${Math.round(bmr)} kcal). You can fine-tune this on the Calorie Calculator page.`;
  }
  if(/water|hydrat/.test(text)){
    return `Aim for about ${profile.waterGoal || 8} glasses (roughly 2 liters) a day — more if you're training hard or it's hot out. You can log glasses right from the Dashboard.`;
  }
  if(/workout|exercise|train/.test(text)){
    const planId = store.get(`pulse_activeplan_${currentUser}`, null);
    const plan = WORKOUT_PLANS.find(p => p.id === planId);
    return plan ? `You're on the "${plan.name}" plan (${plan.days}x/week, ${plan.duration} sessions). Check today's session on your Dashboard!` : `You haven't picked a workout plan yet — head to Workout Plans and choose one that matches your goal.`;
  }
  if(/diet|meal|eat|food|dinner|lunch|breakfast/.test(text)){
    const foods = DIET_FOODS[profile.goal] || DIET_FOODS.maintain;
    const pick = foods.dinner[Math.floor(Math.random()*foods.dinner.length)];
    return `For your "${goalLabel(profile.goal)}" goal, try: ${pick}. See your full Diet Plan page for breakfast, lunch and snacks too.`;
  }
  if(/habit|streak/.test(text)){
    const { streak, best } = computeStreak();
    return `You're currently on a ${streak}-day streak (best ever: ${best} days). Completing any habit, logging water, a meal, or a workout keeps it alive!`;
  }
  if(/motivat|tired|lazy|give up|hard|struggl/.test(text)){
    const lines = [
      "Progress isn't always visible day to day — trust the process and show up anyway. You've got this!",
      "Small consistent actions beat occasional big efforts. One glass of water, one healthy meal, one workout at a time.",
      "You don't have to be perfect, just consistent. Every log you make today is a vote for the person you're becoming.",
    ];
    return lines[Math.floor(Math.random()*lines.length)];
  }
  if(/hi|hello|hey/.test(text)){
    return `Hey! Ask me about your BMI, calorie target, today's workout, diet ideas, or your streak.`;
  }
  if(/thank/.test(text)){
    return `Anytime! Keep logging and I'll keep cheering you on. 🎉`;
  }
  return `I'm a lightweight demo assistant, so I'm best with fitness questions — try asking about your BMI, calorie target, today's workout, a meal idea, or your streak.`;
}

/* ============================================================
   XP / LEVEL SYSTEM
   ============================================================ */
const XP_PER_LEVEL = 100;
const LEVEL_TITLES = ['Rookie','Mover','Committed','Consistent','Fitness Warrior','Iron Will','Elite Athlete','Unstoppable','Legend','FitCoach AI Master'];

function xpData(){ return store.get(`pulse_xp_${currentUser}`, { xp: 0 }); }
function saveXpData(d){ store.set(`pulse_xp_${currentUser}`, d); }
function levelForXp(totalXp){ return Math.floor(totalXp / XP_PER_LEVEL) + 1; }
function levelTitle(level){ return LEVEL_TITLES[Math.min(level-1, LEVEL_TITLES.length-1)]; }

function awardXP(amount, clientX, clientY){
  if(!currentUser) return;
  const d = xpData();
  const prevLevel = levelForXp(d.xp);
  d.xp += amount;
  saveXpData(d);
  const newLevel = levelForXp(d.xp);
  renderXpUI();
  if(typeof clientX === 'number'){
    const el = document.createElement('div');
    el.className = 'xp-float';
    el.textContent = `+${amount} XP`;
    el.style.left = clientX + 'px';
    el.style.top = clientY + 'px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }
  if(newLevel > prevLevel){
    toast(`🎉 Level Up! You're now Level ${newLevel} — ${levelTitle(newLevel)}`, 'success', '🏆');
  }
}

function renderXpUI(){
  if(!currentUser || !$('#xpLevelLabel')) return;
  const d = xpData();
  const level = levelForXp(d.xp);
  const inLevel = d.xp % XP_PER_LEVEL;
  const pct = (inLevel / XP_PER_LEVEL) * 100;
  $('#xpLevelLabel').textContent = `Lv ${level}`;
  $('#xpFill').style.width = `${pct}%`;
  $('#xpCountLabel').textContent = `${inLevel} / ${XP_PER_LEVEL} XP`;
  if($('#achLevel')){
    $('#achLevel').textContent = level;
    $('#achLevelTitle').textContent = levelTitle(level);
    $('#achXp').textContent = d.xp;
    $('#achXpFill').style.width = `${pct}%`;
    $('#achXpText').textContent = `${inLevel} / ${XP_PER_LEVEL} XP to next level`;
    const { streak } = computeStreak();
    $('#achStreak').textContent = streak;
  }
}

/* ============================================================
   ACHIEVEMENTS
   ============================================================ */
const ACHIEVEMENTS = [
  { id:'first_workout', icon:'🏅', name:'First Workout', desc:'Complete your first workout', check: s => s.workoutsDone >= 1 },
  { id:'streak7', icon:'🔥', name:'7 Day Streak', desc:'Keep a 7-day streak alive', check: s => s.streak >= 7 },
  { id:'hydration_hero', icon:'💧', name:'Hydration Hero', desc:'Hit your water goal 5 times', check: s => s.waterGoalHits >= 5 },
  { id:'healthy_eater', icon:'🥗', name:'Healthy Eater', desc:'Log 15 meals', check: s => s.mealsLogged >= 15 },
  { id:'ten_workouts', icon:'🏋️', name:'10 Workouts', desc:'Complete 10 workouts', check: s => s.workoutsDone >= 10 },
  { id:'consistency_king', icon:'⚡', name:'Consistency King', desc:'Reach Level 5', check: s => s.level >= 5 },
  { id:'habit_master', icon:'✅', name:'Habit Master', desc:'Complete 50 habit check-ins', check: s => s.habitChecks >= 50 },
  { id:'streak30', icon:'🏆', name:'Iron Streak', desc:'Keep a 30-day streak alive', check: s => s.streak >= 30 },
];

function achievementsData(){ return store.get(`pulse_achievements_${currentUser}`, { unlocked: [] }); }
function saveAchievementsData(d){ store.set(`pulse_achievements_${currentUser}`, d); }

function gatherAchievementStats(){
  const wLog = workoutLogData();
  const water = waterData();
  const meals = mealsData();
  const habitLog = habitLogData();
  const { streak } = computeStreak();
  const goal = profile.waterGoal || 8;
  let waterGoalHits = 0;
  Object.values(water).forEach(v => { if(v >= goal) waterGoalHits++; });
  let mealsLogged = 0;
  Object.values(meals).forEach(list => mealsLogged += (list||[]).length);
  let habitChecks = 0;
  Object.values(habitLog).forEach(day => { habitChecks += Object.values(day).filter(Boolean).length; });
  return {
    workoutsDone: Object.keys(wLog).length,
    streak,
    waterGoalHits,
    mealsLogged,
    habitChecks,
    level: levelForXp(xpData().xp),
  };
}

function checkAchievements(){
  if(!currentUser) return;
  const stats = gatherAchievementStats();
  const data = achievementsData();
  let newlyUnlocked = [];
  ACHIEVEMENTS.forEach(a => {
    if(!data.unlocked.includes(a.id) && a.check(stats)){
      data.unlocked.push(a.id);
      newlyUnlocked.push(a);
    }
  });
  if(newlyUnlocked.length){
    saveAchievementsData(data);
    newlyUnlocked.forEach(a => toast(`🏆 Achievement unlocked: ${a.name}`, 'success', a.icon));
  }
  renderAchievements();
  renderChallenges();
}

function renderAchievements(){
  if(!$('#achievementsGrid')) return;
  const data = achievementsData();
  $('#achUnlockedCount').textContent = `${data.unlocked.length} / ${ACHIEVEMENTS.length}`;
  $('#achievementsGrid').innerHTML = ACHIEVEMENTS.map(a => {
    const unlocked = data.unlocked.includes(a.id);
    return `<div class="achievement-card ${unlocked ? 'unlocked' : ''}">
      <span class="ach-icon">${a.icon}</span>
      <strong>${a.name}</strong>
      <span>${unlocked ? a.desc : 'Locked'}</span>
    </div>`;
  }).join('');
  renderChallenges();
}

/* ============================================================
   WEEKLY CHALLENGES (derived from this week's activity)
   ============================================================ */
function weekDates(){
  const today = new Date();
  const dow = today.getDay(); // 0=Sun
  const monday = addDays(today, dow === 0 ? -6 : 1 - dow);
  const dates = [];
  for(let i=0;i<7;i++) dates.push(dateKey(addDays(monday, i)));
  return dates;
}

function renderChallenges(){
  if(!$('#challengeList') || !currentUser) return;
  const dates = weekDates();
  const water = waterData(), wLog = workoutLogData(), meals = mealsData(), habitLog = habitLogData();
  const goal = profile.waterGoal || 8;

  const waterDaysHit = dates.filter(d => (water[d]||0) >= goal).length;
  const workoutsThisWeek = dates.filter(d => !!wLog[d]).length;
  let stepsData_ = stepsData();
  const stepsDaysHit = dates.filter(d => (stepsData_[d]||0) >= 10000).length;
  const nutritionDaysHit = dates.filter(d => (meals[d]||[]).length > 0).length;

  const challenges = [
    { icon:'💧', label:'Drink 8 glasses daily', current: waterDaysHit, target: 7 },
    { icon:'🏋️', label:'Complete 5 workouts', current: Math.min(workoutsThisWeek,5), target: 5 },
    { icon:'👟', label:'Reach 10,000 steps', current: stepsDaysHit, target: 7 },
    { icon:'🥗', label:'Maintain nutrition goals', current: nutritionDaysHit, target: 7 },
  ];
  $('#challengeList').innerHTML = challenges.map(c => {
    const pct = Math.min(100, Math.round((c.current/c.target)*100));
    const complete = c.current >= c.target;
    return `<div class="challenge-item ${complete?'complete':''}">
      <span class="challenge-icon">${c.icon}</span>
      <div class="challenge-info">
        <strong>${c.icon === '💧' ? '💧' : ''}${c.label}</strong>
        <div class="challenge-track"><div class="challenge-fill" style="width:${pct}%;"></div></div>
      </div>
      <span class="challenge-pct">${c.current}/${c.target}${complete ? ' ✓' : ''}</span>
    </div>`;
  }).join('');
}

/* ============================================================
   SLEEP TRACKER
   ============================================================ */
function sleepData(){ return store.get(`pulse_sleep_${currentUser}`, {}); }
function saveSleepData(d){ store.set(`pulse_sleep_${currentUser}`, d); }
const SLEEP_GOAL_MIN = 8*60;

function renderSleepTracker(){
  if(!$('#sleepLabel')) return;
  const today = getToday();
  const mins = sleepData()[today] || 0;
  const h = Math.floor(mins/60), m = mins%60;
  $('#sleepLabel').textContent = `${h}h ${m}m / 8h`;
  $('#sleepFill').style.width = `${Math.min(100, (mins/SLEEP_GOAL_MIN)*100)}%`;
}
on($('#sleepPlus'), 'click', e => {
  const today = getToday();
  const d = sleepData();
  d[today] = Math.min(16*60, (d[today]||0) + 30);
  saveSleepData(d);
  renderSleepTracker(); renderDashboard();
  awardXP(5, e.clientX, e.clientY);
});
on($('#sleepMinus'), 'click', () => {
  const today = getToday();
  const d = sleepData();
  d[today] = Math.max(0, (d[today]||0) - 30);
  saveSleepData(d);
  renderSleepTracker(); renderDashboard();
});

/* ============================================================
   STEP TRACKER
   ============================================================ */
function stepsData(){ return store.get(`pulse_steps_${currentUser}`, {}); }
function saveStepsData(d){ store.set(`pulse_steps_${currentUser}`, d); }
const STEPS_GOAL = 10000;

function renderStepsTracker(){
  if(!$('#stepsLabel')) return;
  const today = getToday();
  const steps = stepsData()[today] || 0;
  $('#stepsLabel').textContent = `${steps.toLocaleString()} / ${STEPS_GOAL.toLocaleString()} steps`;
  $('#stepsFill').style.width = `${Math.min(100, (steps/STEPS_GOAL)*100)}%`;
}
on($('#stepsPlus'), 'click', e => {
  const today = getToday();
  const d = stepsData();
  d[today] = (d[today]||0) + 500;
  saveStepsData(d);
  renderStepsTracker(); renderDashboard();
  awardXP(5, e.clientX, e.clientY);
  if(d[today] >= STEPS_GOAL && (d[today]-500) < STEPS_GOAL) toast('🎉 Daily step goal reached!', 'success');
  checkAchievements();
});

/* ============================================================
   FITNESS SCORE (composite, dynamic per user)
   ============================================================ */
// True only if the CURRENT user has logged at least one real piece of
// activity data (ever) — water, a meal, a workout, a completed habit,
// sleep, or steps. A brand-new account (profile set up but nothing
// logged yet) must NOT earn any Fitness Score just for existing.
function userHasAnyActivity(){
  const water = waterData();
  if(Object.values(water).some(v => (v||0) > 0)) return true;

  const meals = mealsData();
  if(Object.values(meals).some(list => Array.isArray(list) && list.length > 0)) return true;

  const wLog = workoutLogData();
  if(Object.keys(wLog).length > 0) return true;

  const habitLog = habitLogData();
  if(Object.values(habitLog).some(day => day && Object.values(day).some(Boolean))) return true;

  const sleep = sleepData();
  if(Object.values(sleep).some(v => (v||0) > 0)) return true;

  const steps = stepsData();
  if(Object.values(steps).some(v => (v||0) > 0)) return true;

  return false;
}

function computeFitnessScore(){
  const today = getToday();

  // Brand-new user with no logged activity anywhere: every category is
  // genuinely 0 — do not let BMI (or any other fallback) contribute
  // points on its own. As soon as the user logs anything real, the
  // normal weighted calculation below takes over.
  if(!userHasAnyActivity()){
    return {
      total: 0,
      breakdown: [
        { label:'BMI', value: 0 },
        { label:'Hydration', value: 0 },
        { label:'Nutrition', value: 0 },
        { label:'Consistency', value: 0 },
        { label:'Habits', value: 0 },
        { label:'Sleep', value: 0 },
      ]
    };
  }

  const bmi = calcBMI(profile.weight, profile.height);
  const bmiScore = bmi >= 18.5 && bmi < 25 ? 100 : bmi < 18.5 ? Math.max(40, 100 - (18.5-bmi)*12) : Math.max(30, 100 - (bmi-25)*6);

  const goal = profile.waterGoal || 8;
  const waterScore = Math.min(100, ((waterData()[today]||0) / goal) * 100);

  const bmr = calcBMR(profile.gender, profile.weight, profile.height, profile.age);
  const tdee = bmr * profile.activity * goalMultiplier(profile.goal);
  const loggedCal = (mealsData()[today]||[]).reduce((s,m)=>s+m.calories,0);
  // No fallback of 50 anymore: if there's nothing logged today, the
  // nutrition category is 0, not an assumed "average" score.
  const nutritionScore = (tdee && loggedCal > 0) ? Math.max(0, 100 - Math.min(100, Math.abs(loggedCal - tdee) / tdee * 100)) : 0;

  const dates = weekDates();
  const wLog = workoutLogData();
  const workoutsThisWeek = dates.filter(d => !!wLog[d]).length;
  const consistencyScore = Math.min(100, (workoutsThisWeek/5)*100);

  const habitList = habitsListData();
  const habitLogToday = habitLogData()[today] || {};
  const habitsDoneToday = habitList.filter(h => habitLogToday[h.id]).length;
  // No fallback of 50 anymore: an empty habit list or nothing checked
  // off today both mean 0, not an assumed "average" score.
  const habitScore = habitList.length ? (habitsDoneToday / habitList.length) * 100 : 0;

  const sleepMins = sleepData()[today] || 0;
  const sleepScore = Math.min(100, (sleepMins/SLEEP_GOAL_MIN)*100);

  const weights = { bmi:0.2, water:0.15, nutrition:0.2, consistency:0.2, habits:0.15, sleep:0.1 };
  const total = bmiScore*weights.bmi + waterScore*weights.water + nutritionScore*weights.nutrition +
                consistencyScore*weights.consistency + habitScore*weights.habits + sleepScore*weights.sleep;

  return {
    total: Math.round(total),
    breakdown: [
      { label:'BMI', value: Math.round(bmiScore) },
      { label:'Hydration', value: Math.round(waterScore) },
      { label:'Nutrition', value: Math.round(nutritionScore) },
      { label:'Consistency', value: Math.round(consistencyScore) },
      { label:'Habits', value: Math.round(habitScore) },
      { label:'Sleep', value: Math.round(sleepScore) },
    ]
  };
}

function renderFitnessScore(){
  if(!$('#fitnessScoreRing')) return;
  const { total, breakdown } = computeFitnessScore();
  const color = total >= 80 ? 'var(--success)' : total >= 55 ? 'var(--lime)' : total >= 35 ? 'var(--warning)' : 'var(--coral)';
  $('#fitnessScoreRing').innerHTML = `
    <div style="position:relative; display:inline-block;">
      ${ringSVG(total/100, color, 130, 11)}
      <div style="position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center;">
        <strong style="font-family:var(--font-mono); font-size:28px;">${total}</strong>
        <span style="font-size:10px; color:var(--text-muted);">/ 100</span>
      </div>
    </div>`;
  $('#scoreBreakdown').innerHTML = breakdown.map(b => `<span class="score-chip">${b.label} ${b.value}</span>`).join('');
}

/* ============================================================
   DAILY READINESS
   ============================================================ */
function computeReadiness(){
  const today = getToday();
  const sleepMins = sleepData()[today] || sleepData()[dateKey(addDays(new Date(),-1))] || 0;
  const sleepScore = Math.min(100, (sleepMins/SLEEP_GOAL_MIN)*100);
  const goal = profile.waterGoal || 8;
  const waterScore = Math.min(100, ((waterData()[today]||0)/goal)*100);
  const yesterdayKey = dateKey(addDays(new Date(),-1));
  const trainedYesterday = !!workoutLogData()[yesterdayKey];
  const recoveryScore = trainedYesterday ? 65 : 95;
  const habitList = habitsListData();
  const habitLogToday = habitLogData()[today] || {};
  const habitScore = habitList.length ? (habitList.filter(h => habitLogToday[h.id]).length/habitList.length)*100 : 60;
  const meals = (mealsData()[today]||[]).length > 0 ? 90 : 60;

  const total = Math.round(sleepScore*0.35 + waterScore*0.2 + recoveryScore*0.25 + habitScore*0.1 + meals*0.1);
  return Math.max(0, Math.min(100, total));
}
function renderReadiness(){
  if(!$('#readinessValue')) return;
  const val = computeReadiness();
  $('#readinessValue').textContent = `${val}%`;
  const badge = $('#readinessBadge');
  if(val >= 65){ badge.textContent = '🟢 Ready to Train'; badge.className = 'readiness-badge ready'; }
  else { badge.textContent = '🟡 Consider a lighter session'; badge.className = 'readiness-badge light'; }
}

/* ============================================================
   SMART DAILY INSIGHT (varies per user's real data)
   ============================================================ */
function renderDailyInsight(){
  if(!$('#dailyInsight')) return;
  const today = getToday();
  const goal = profile.waterGoal || 8;
  const waterToday = waterData()[today] || 0;
  const { streak } = computeStreak();
  const dates = weekDates();
  const wLog = workoutLogData();
  const workoutsThisWeek = dates.filter(d => !!wLog[d]).length;
  const habitList = habitsListData();
  const habitLogToday = habitLogData()[today] || {};
  const habitsDone = habitList.filter(h => habitLogToday[h.id]).length;

  const insights = [];
  if(waterToday < goal) insights.push(`You're ${goal-waterToday} glass${goal-waterToday===1?'':'es'} below your water target today.`);
  if(workoutsThisWeek >= 4) insights.push(`You've completed ${workoutsThisWeek} workouts this week — great consistency!`);
  if(streak >= 3) insights.push(`Your ${streak}-day streak is building real momentum. Keep showing up, ${(profile.name||'').split(' ')[0]}.`);
  if(habitList.length && habitsDone === habitList.length) insights.push(`Every habit checked off today — that's a perfect day.`);
  if(!insights.length) insights.push(`Log your water, a meal, or today's workout to unlock a personalized insight.`);

  const seed = (Number(dateKey().replace(/-/g,'')) + (profile.name||'').length) % insights.length;
  $('#dailyInsight').textContent = insights[seed % insights.length];
}

/* ============================================================
   NOTIFICATION CENTER
   ============================================================ */
function notifReadState(){ return store.get(`pulse_notifread_${currentUser}`, {}); }
function saveNotifReadState(d){ store.set(`pulse_notifread_${currentUser}`, d); }

function buildNotifications(){
  const today = getToday();
  const goal = profile.waterGoal || 8;
  const waterToday = waterData()[today] || 0;
  const list = [];
  if(waterToday < goal) list.push({ id:'water', icon:'💧', title:`You're ${goal-waterToday} glasses behind your water goal.`, sub:'Hydration', view:'dashboard' });
  const activePlanId = store.get(`pulse_activeplan_${currentUser}`, null);
  if(activePlanId && !workoutLogData()[today]) list.push({ id:'workout', icon:'🏋️', title:'Your workout is waiting.', sub:'Training', view:'dashboard' });
  const { streak } = computeStreak();
  if(streak >= 2) list.push({ id:'streak', icon:'🔥', title:`You're on a ${streak}-day streak.`, sub:'Consistency', view:'dashboard' });
  const bmr = calcBMR(profile.gender, profile.weight, profile.height, profile.age);
  const tdee = Math.round(bmr * profile.activity * goalMultiplier(profile.goal));
  const loggedCal = (mealsData()[today]||[]).reduce((s,m)=>s+m.calories,0);
  const remaining = tdee - loggedCal;
  if(remaining > 0) list.push({ id:'calories', icon:'🍽️', title:`You have ${remaining} kcal remaining today.`, sub:'Nutrition', view:'dashboard' });
  const ach = achievementsData();
  if(ach.unlocked.length) list.push({ id:'achievement', icon:'🏆', title:`You have ${ach.unlocked.length} achievement${ach.unlocked.length===1?'':'s'} unlocked.`, sub:'Achievements', view:'achievements' });
  if(!list.length) list.push({ id:'allgood', icon:'✅', title:"You're all caught up — nice work today.", sub:'System', view:'dashboard' });
  return list;
}

function renderNotifications(){
  if(!$('#notifList') || !currentUser) return;
  const notifs = buildNotifications();
  const read = notifReadState();
  const anyUnread = notifs.some(n => !read[n.id]);
  $('#notifDot').style.display = anyUnread ? 'block' : 'none';
  $('#notifList').innerHTML = notifs.length
    ? notifs.map(n => `<div class="notif-item ${read[n.id] ? '' : 'unread'}" data-id="${n.id}" data-view="${n.view}">
        <span class="notif-icon">${n.icon}</span>
        <div class="notif-text"><strong>${n.sub}</strong><span>${escapeHtml(n.title)}</span></div>
      </div>`).join('')
    : `<div class="notif-empty">No notifications right now.</div>`;
}
on($('#notifList'), 'click', e => {
  const item = e.target.closest('.notif-item'); if(!item) return;
  const read = notifReadState();
  read[item.dataset.id] = true;
  saveNotifReadState(read);
  switchView(item.dataset.view);
  closeNotifPanel();
  renderNotifications();
});
on($('#markAllReadBtn'), 'click', () => {
  const notifs = buildNotifications();
  const read = {};
  notifs.forEach(n => read[n.id] = true);
  saveNotifReadState(read);
  renderNotifications();
  toast('All notifications marked as read.', 'info');
});
function openNotifPanel(){ $('#notifPanel').classList.add('open'); renderNotifications(); }
function closeNotifPanel(){ $('#notifPanel').classList.remove('open'); }
document.addEventListener('click', e => {
  if(!$('#notifPanel')) return;
  if($('#notifPanel').classList.contains('open') && !e.target.closest('.notif-wrap')) closeNotifPanel();
});

/* ============================================================
   FOOD SEARCH (local demo dataset)
   ============================================================ */
const FOOD_DATABASE = [
  {name:'Chicken Breast (grilled, 150g)', cal:248}, {name:'Chicken Curry (1 bowl)', cal:340},
  {name:'Grilled Chicken Salad', cal:310}, {name:'Chicken Caesar Wrap', cal:420},
  {name:'Brown Rice (1 cup cooked)', cal:216}, {name:'White Rice (1 cup cooked)', cal:205},
  {name:'Salmon Fillet (150g)', cal:280}, {name:'Grilled Salmon & Veg', cal:410},
  {name:'Greek Yogurt (170g)', cal:100}, {name:'Greek Yogurt with Berries', cal:180},
  {name:'Oatmeal (1 cup, cooked)', cal:158}, {name:'Banana (medium)', cal:105},
  {name:'Apple (medium)', cal:95}, {name:'Almonds (28g)', cal:164},
  {name:'2 Whole Eggs (fried)', cal:180}, {name:'4-Egg Omelette with Spinach', cal:320},
  {name:'Avocado Toast', cal:270}, {name:'Quinoa Bowl with Veggies', cal:350},
  {name:'Beef Steak (200g)', cal:450}, {name:'Turkey Sandwich', cal:320},
  {name:'Protein Shake', cal:150}, {name:'Peanut Butter Toast', cal:260},
  {name:'Caesar Salad (no chicken)', cal:180}, {name:'Vegetable Stir-fry with Tofu', cal:290},
  {name:'Pasta with Tomato Sauce', cal:380}, {name:'Sweet Potato (medium, baked)', cal:112},
  {name:'Broccoli (1 cup, steamed)', cal:55}, {name:'Cottage Cheese (1 cup)', cal:220},
  {name:'Mixed Nuts (30g)', cal:170}, {name:'Dark Chocolate (30g)', cal:170},
];

function openFoodSearchModal(){ $('#foodSearchInput').value=''; $('#foodResults').innerHTML=''; openModal('#foodSearchModal'); $('#foodSearchInput').focus(); }
on($('#openFoodSearchBtn'), 'click', openFoodSearchModal);
on($('#foodSearchCloseBtn'), 'click', () => closeModal('#foodSearchModal'));
on($('#foodSearchInput'), 'input', e => {
  const q = e.target.value.trim().toLowerCase();
  if(!q){ $('#foodResults').innerHTML = ''; return; }
  const results = FOOD_DATABASE.filter(f => f.name.toLowerCase().includes(q)).slice(0, 12);
  $('#foodResults').innerHTML = results.length
    ? results.map((f,i) => `<div class="food-result-item">
        <div><div class="food-name">${escapeHtml(f.name)}</div><div class="food-cal">${f.cal} kcal</div></div>
        <button class="btn btn-primary btn-sm" data-food-idx="${i}" data-food-name="${escapeHtml(f.name)}" data-food-cal="${f.cal}">Add to Today's Meals</button>
      </div>`).join('')
    : `<div class="notif-empty">No foods match "${escapeHtml(q)}".</div>`;
});
on($('#foodResults'), 'click', e => {
  const btn = e.target.closest('button[data-food-name]'); if(!btn) return;
  const today = getToday();
  const data = mealsData();
  data[today] = data[today] || [];
  data[today].push({ name: btn.dataset.foodName, calories: Number(btn.dataset.foodCal), time: new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) });
  saveMealsData(data);
  renderMealTracker(); renderDashboard();
  toast(`Added "${btn.dataset.foodName}" to today's meals. +10 XP`, 'success');
  awardXP(10, e.clientX, e.clientY);
  checkAchievements();
  closeModal('#foodSearchModal');
});

/* ============================================================
   QUICK ACTIONS (dashboard)
   ============================================================ */
on($('#qaHeight'), 'click', () => { switchView('bmi'); openHeightPhotoModal(); });
on($('#qaLogMeal'), 'click', () => { switchView('dashboard'); $('#mealName')?.focus(); });
on($('#qaWater'), 'click', e => $('#waterPlus').dispatchEvent(new MouseEvent('click', {clientX:e.clientX, clientY:e.clientY})));
on($('#qaSleep'), 'click', e => $('#sleepPlus').dispatchEvent(new MouseEvent('click', {clientX:e.clientX, clientY:e.clientY})));
on($('#qaSteps'), 'click', e => $('#stepsPlus').dispatchEvent(new MouseEvent('click', {clientX:e.clientX, clientY:e.clientY})));

/* ============================================================
   WEEKLY REPORT + PERSONAL RECORDS
   ============================================================ */
function computeWeeklyReport(){
  const dates = weekDates();
  const wLog = workoutLogData(), meals = mealsData(), water = waterData();
  const workouts = dates.filter(d => !!wLog[d]).length;
  let caloriesTracked = 0; dates.forEach(d => caloriesTracked += (meals[d]||[]).reduce((s,m)=>s+m.calories,0));
  const avgWater = Math.round(dates.reduce((s,d)=>s+(water[d]||0),0) / 7 * 10) / 10;
  const sData = sleepData();
  const avgSleepMin = Math.round(dates.reduce((s,d)=>s+(sData[d]||0),0) / 7);
  const stData = stepsData();
  const totalSteps = dates.reduce((s,d)=>s+(stData[d]||0),0);
  const { streak } = computeStreak();
  const xpThisWeek = xpData().xp;
  const score = computeFitnessScore().total;
  return { workouts, caloriesTracked, avgWater, avgSleepMin, totalSteps, streak, xpThisWeek, score };
}

function renderWeeklyReport(){
  if(!$('#weeklyReportBox')) return;
  const r = computeWeeklyReport();
  const items = [
    { label:'Workouts completed', value: r.workouts },
    { label:'Calories tracked', value: `${r.caloriesTracked} kcal` },
    { label:'Average water', value: `${r.avgWater} glasses` },
    { label:'Average sleep', value: `${Math.floor(r.avgSleepMin/60)}h ${r.avgSleepMin%60}m` },
    { label:'Steps this week', value: r.totalSteps.toLocaleString() },
    { label:'Current streak', value: `${r.streak} days` },
    { label:'Fitness Score', value: r.score },
  ];
  $('#weeklyReportBox').innerHTML = items.map(i => `<div class="wr-item"><span>${i.label}</span><strong>${i.value}</strong></div>`).join('');
}

function personalRecordsData(){ return store.get(`pulse_personalrecords_${currentUser}`, { longestStreak:0, mostWorkoutsWeek:0, highestXp:0, mostHydrationDays:0 }); }
function savePersonalRecordsData(d){ store.set(`pulse_personalrecords_${currentUser}`, d); }

function updatePersonalRecords(){
  if(!currentUser) return;
  const pr = personalRecordsData();
  const { best } = computeStreak();
  pr.longestStreak = Math.max(pr.longestStreak, best);
  const dates = weekDates();
  const wLog = workoutLogData();
  pr.mostWorkoutsWeek = Math.max(pr.mostWorkoutsWeek, dates.filter(d => !!wLog[d]).length);
  pr.highestXp = Math.max(pr.highestXp, xpData().xp);
  const water = waterData(); const goal = profile.waterGoal || 8;
  pr.mostHydrationDays = Math.max(pr.mostHydrationDays, Object.values(water).filter(v => v >= goal).length);
  savePersonalRecordsData(pr);
  return pr;
}

function renderPersonalRecords(){
  if(!$('#personalRecordsBox')) return;
  const pr = updatePersonalRecords();
  $('#personalRecordsBox').innerHTML = `
    <div class="stat-card"><span class="stat-label">Longest streak</span><strong>${pr.longestStreak} days</strong></div>
    <div class="stat-card"><span class="stat-label">Most workouts / week</span><strong>${pr.mostWorkoutsWeek}</strong></div>
    <div class="stat-card"><span class="stat-label">Highest XP</span><strong>${pr.highestXp}</strong></div>
    <div class="stat-card"><span class="stat-label">Hydration goals hit</span><strong>${pr.mostHydrationDays} days</strong></div>`;
}

/* ============================================================
   DELETE ACCOUNT
   ============================================================ */
on($('#deleteAccountBtn'), 'click', () => {
  confirmModal('Delete your FitCoach AI account?', 'Are you sure you want to permanently delete your FitCoach AI account and all associated data? This cannot be undone.', () => {
    const email = currentUser;
    const keys = ['profile','water','meals','workoutlog','habitlist','habitlog','weightlog','activeplan','chat',
                  'xp','achievements','sleep','steps','notifread','personalrecords'];
    keys.forEach(k => store.remove(`pulse_${k}_${email}`));
    const users = getUsers();
    delete users[email];
    saveUsers(users);
    currentUser = null; profile = null;
    store.remove('pulse_currentUser');
    closeAiPanel();
    $('#appShell').classList.add('hidden');
    $('#authScreen').classList.remove('hidden');
    $('#loginForm').reset(); $('#registerForm').reset();
    toast('Your FitCoach AI account has been permanently deleted.', 'info', '🗑️');
  });
});

/* ============================================================
   SMALL UTILS
   ============================================================ */
function escapeHtml(str){
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

/* global search: simple client-side filter across nav + quick jump */
on($('#globalSearch'), 'input', e => {
  const q = e.target.value.trim().toLowerCase();
  if(!q) return;
  const map = { bmi:'bmi', calorie:'calorie', workout:'workout', diet:'diet', habit:'habits', progress:'progress', water:'dashboard', meal:'dashboard', setting:'settings' };
  const key = Object.keys(map).find(k => q.includes(k));
  if(key && e.inputType === undefined){ /* no-op, avoid nav jump on plain typing */ }
});
on($('#globalSearch'), 'keydown', e => {
  if(e.key !== 'Enter') return;
  const q = e.target.value.trim().toLowerCase();
  const map = { bmi:'bmi', calorie:'calorie', workout:'workout', diet:'diet', habit:'habits', progress:'progress', setting:'settings', dashboard:'dashboard' };
  const key = Object.keys(map).find(k => q.includes(k));
  if(key){ switchView(map[key]); toast(`Jumped to ${map[key]}.`, 'info', '🔎'); }
  else toast('No matching page — try "BMI", "diet", "habits"…', 'error');
});

on($('#notifBtn'), 'click', e => {
  e.stopPropagation();
  $('#notifPanel').classList.contains('open') ? closeNotifPanel() : openNotifPanel();
});

/* keyboard shortcut: press "/" to focus search, "Esc" to close panels */
document.addEventListener('keydown', e => {
  if(e.key === '/' && document.activeElement.tagName !== 'INPUT' && !$('#appShell').classList.contains('hidden')){
    e.preventDefault(); $('#globalSearch').focus();
  }
  if(e.key === 'Escape'){
    closeAiPanel();
    $('#modalOverlay').classList.remove('open');
    closeHeightPhotoModal();
    closeSidebar();
  }
});

/* ============================================================
   BOOTSTRAP ON LOAD
   ============================================================ */
function boot(){
  const savedUser = store.get('pulse_currentUser', null);
  const users = getUsers();
  if(savedUser && users[savedUser]){
    currentUser = savedUser;
    profile = store.get(`pulse_profile_${savedUser}`, null);
    if(profile && users[savedUser].name && profile.name !== users[savedUser].name){
      profile.name = users[savedUser].name;
      store.set(`pulse_profile_${savedUser}`, profile);
    }
    $('#authScreen').classList.add('hidden');
    if(!profile || !profile.onboarded){ startOnboarding(); }
    else { launchApp(); }
  }
  applyThemeUI();
}
boot();

})();
