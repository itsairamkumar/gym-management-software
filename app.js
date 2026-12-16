/* ==========================================================================
   IronPulse.ai — Executive Gym OS & Athlete Biometric Platform (app.js)
   Features:
     • Serene Dual-Zone Dashboard (7-Day Week Strip, Biometric Athlete Stage,
       3x2 Bento Visualizations, Sculpted Collapsible Obsidian Program Dock,
       Teal/Olive/Copper Frosted Cards & 230° Radial Rhythm Gauge)
     • Full-Stack 3-Screen Authentication (Sign In, Sign Up, 2-Step Forgot PIN)
       with Google Sheets API + Resilient Local Hybrid Fallback
     • SWR Caching, Optimistic Check-In/Out, ISO QR & Code-39 Barcode Engine,
       80mm Thermal Receipt Printer, Ctrl+K Command Palette & AI Fitness Lab
   ========================================================================== */
(() => {
  'use strict';

  const DEFAULT_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbwA8O5VGIK89XB9N6kGThQIJTrHT1mzrecbq64N1ZWf11rewaB-5xhgrwPp11KUxQs/exec';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const esc = (val) => String(val ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));

  const cur = (num) => {
    const code = (D.settings && D.settings.currency) || 'INR';
    const sym = code === 'USD' ? '$' : code === 'EUR' ? '€' : '₹';
    return sym + Number(num || 0).toLocaleString('en-IN');
  };

  const todayStr = () => {
    const d = new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  };

  const nowTimeStr = () => {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };

  const addDays = (dateStr, days) => {
    const parts = String(dateStr).split('-').map(Number);
    const dt = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 12, 0, 0);
    dt.setDate(dt.getDate() + Number(days || 0));
    return dt.getFullYear() + '-' +
      String(dt.getMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getDate()).padStart(2, '0');
  };

  /* ==========================================================================
     1. STATE, STORAGE & MEMBER O(1) INDEX
     ========================================================================== */

  const Storage = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        if (raw === null) return fallback;
        const parsed = JSON.parse(raw);
        return parsed ?? fallback;
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (e) {
        /* ignore quota errors */
      }
    },
    del(key) {
      try {
        localStorage.removeItem(key);
      } catch (e) {
        /* ignore */
      }
    }
  };

  const SessionStore = {
    get(key, fallback) {
      try {
        const raw = sessionStorage.getItem(key);
        if (raw === null) return fallback;
        const parsed = JSON.parse(raw);
        return parsed ?? fallback;
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        sessionStorage.setItem(key, JSON.stringify(value));
      } catch (e) {
        /* ignore */
      }
    },
    del(key) {
      try {
        sessionStorage.removeItem(key);
      } catch (e) {
        /* ignore */
      }
    }
  };

  const S = {
    url: Storage.get('gym_url', '') || DEFAULT_WEB_APP_URL,
    token: Storage.get('gym_token', '') || SessionStore.get('gym_token', ''),
    user: Storage.get('gym_user', null) || SessionStore.get('gym_user', null),
    queue: Storage.get('gym_queue', []),
    dockCollapsed: Storage.get('gym_dock_collapsed', false),
    authScreen: 'signin', // 'signin' | 'signup' | 'forgot'
    forgotStage: 1,
    recoveryToken: '',
    recoveryDemoOtp: '',
    recoveryUsername: '',
    pin: '',
    view: '',
    filter: 'ALL',
    attTab: 'INSIDE',
    userTab: 'USERS',
    scan: null,
    ptMember: '',
    labMember: '',
    fees: Storage.get('gym_fees_cache', null),
    feesKey: '',
    feeFrom: '',
    feeTo: '',
    feeSearch: '',
    search: '',
    users: [],
    logs: [],
    weekOffset: 0,
    selectedDate: todayStr(),
    lastLatency: 24,
    // Rest Timer
    timerTotal: 60,
    timerLeft: 60,
    timerRunning: false,
    timerId: null,
    // Calculators
    calcLiftW: 70,
    calcLiftR: 6,
    calcHeight: 174,
    calcWeight: 76,
    calcMult: 1.55
  };

  function isTrainerMatch(member, user) {
    if (!member || !user) return false;
    const assigned = String(member.AssignedTrainer || '').trim().toLowerCase();
    if (!assigned) return false;
    const uName = String(user.username || '').trim().toLowerCase();
    const fName = String(user.fullName || '').trim().toLowerCase();
    return assigned === uName || assigned === fName || (fName && assigned.includes(fName)) || (uName && assigned.includes(uName));
  }

  function computeMemberLiveFields(expiryDateStr, alertWindowDays = 7) {
    const tParts = todayStr().split('-').map(Number);
    const eParts = String(expiryDateStr || todayStr()).split('-').map(Number);
    const tMs = new Date(tParts[0], (tParts[1] || 1) - 1, tParts[2] || 1, 12, 0, 0).getTime();
    const eMs = new Date(eParts[0], (eParts[1] || 1) - 1, eParts[2] || 1, 12, 0, 0).getTime();
    const daysRemaining = Math.round((eMs - tMs) / 86400000);
    const liveStatus = daysRemaining < 0 ? 'EXPIRED' : daysRemaining <= alertWindowDays ? 'EXPIRING_SOON' : 'ACTIVE';
    return { daysRemaining, liveStatus };
  }

  function stripFinancialsFromMember(m) {
    const copy = { ...m };
    delete copy.TotalFee;
    delete copy.PaidAmount;
    delete copy.BalanceDue;
    return copy;
  }

  function buildDefaultBootstrap(forUser = null) {
    const t = todayStr();
    const role = forUser && forUser.role ? forUser.role : 'ADMIN';
    const defaultPlans = [
      { PlanID: 'PLN-01', PlanName: 'Monthly Basic', DurationDays: '30', Price: '1500', PTSessionsIncluded: '0', Description: 'Full gym floor & cardio zone (6 AM - 10 PM)', Status: 'ACTIVE' },
      { PlanID: 'PLN-02', PlanName: 'Quarterly Gold', DurationDays: '90', Price: '4000', PTSessionsIncluded: '3', Description: 'Gym floor + group HIIT classes + body composition check', Status: 'ACTIVE' },
      { PlanID: 'PLN-03', PlanName: 'Half-Yearly Pro', DurationDays: '180', Price: '7500', PTSessionsIncluded: '6', Description: 'All access + steam/locker + monthly trainer assessment', Status: 'ACTIVE' },
      { PlanID: 'PLN-04', PlanName: 'Platinum Annual', DurationDays: '365', Price: '13500', PTSessionsIncluded: '12', Description: 'VIP unlimited access + dedicated locker + 12 PT sessions', Status: 'ACTIVE' }
    ];
    const baseSettings = {
      gym_name: 'IronPulse Fitness Club',
      tagline: 'Train Hard. Track Smart.',
      currency: 'INR',
      expiry_alert_days: '7',
      address: '2nd Floor, Arena Plaza, Sector 4',
      phone: '+91-9876543210'
    };

    if (role === 'MEMBER') {
      const mid = (forUser && forUser.linkedMemberId) || 'GYM-1099';
      const fullName = (forUser && forUser.fullName) || 'Rahul Sharma';
      const memberRec = (forUser && forUser.memberProfile) || {
        MemberID: mid,
        FullName: fullName,
        Phone: (forUser && forUser.phone) || '+919876543210',
        Email: (forUser && forUser.email) || '',
        Gender: 'Male',
        Age: '27',
        BloodGroup: 'O+',
        FitnessGoal: (forUser && forUser.fitnessGoal) || 'Strength & Hypertrophy',
        PlanID: 'PLN-02',
        PlanName: 'Quarterly Gold',
        StartDate: addDays(t, -18),
        ExpiryDate: addDays(t, 72),
        TotalFee: '4000',
        PaidAmount: '4000',
        BalanceDue: '0',
        AssignedTrainer: 'Coach Arjun Singh',
        LockerNo: 'L-118',
        Status: 'ACTIVE',
        daysRemaining: 72,
        liveStatus: 'ACTIVE'
      };
      return {
        settings: baseSettings,
        plans: defaultPlans,
        insideCount: 5,
        hourlyCrowd: { '06': 5, '07': 7, '08': 4, '17': 6, '18': 9, '19': 7 },
        member: memberRec,
        attendanceHistory: [
          { AttendanceID: 'ATT-L1', Date: t, MemberID: mid, MemberName: fullName, PlanName: memberRec.PlanName, CheckInTime: '06:20', CheckOutTime: '07:25', DurationMins: '65', AccessStatus: 'GRANTED' },
          { AttendanceID: 'ATT-L2', Date: addDays(t, -2), MemberID: mid, MemberName: fullName, PlanName: memberRec.PlanName, CheckInTime: '06:30', CheckOutTime: '07:35', DurationMins: '65', AccessStatus: 'GRANTED' },
          { AttendanceID: 'ATT-L3', Date: addDays(t, -5), MemberID: mid, MemberName: fullName, PlanName: memberRec.PlanName, CheckInTime: '06:45', CheckOutTime: '07:45', DurationMins: '60', AccessStatus: 'GRANTED' }
        ],
        fees: [
          { ReceiptNo: 'REC-2026-1001', Date: memberRec.StartDate, MemberID: mid, MemberName: fullName, PlanName: memberRec.PlanName, AmountPaid: memberRec.PaidAmount, Discount: '0', PaymentMode: 'UPI', ReferenceNo: 'UPI-409281', BalanceAfter: memberRec.BalanceDue, CollectedBy: 'reception' }
        ],
        pt: [
          { SessionID: 'PT-M01', Date: addDays(t, -2), MemberID: mid, MemberName: fullName, TrainerUsername: 'trainer', TrainerName: 'Coach Arjun Singh', WorkoutFocus: 'Upper Push & Scapular Control', Notes: 'Progressive overload on incline press', Status: 'COMPLETED' }
        ],
        workouts: [{
          PlanAssignID: 'WP-LOCAL',
          MemberID: mid,
          TrainerUsername: 'trainer',
          WorkoutSplit: 'Mon: Upper Push & Core | Tue: Lower Squat & Mobility | Thu: Pull Hypertrophy | Sat: Metabolic Conditioning & Breathwork',
          DietNotes: '2,350 kcal/day · 155g protein · 3.5L electrolyte hydration · 7.5h recovery sleep',
          TargetWeight: '74'
        }],
        memberLogs: [
          { LogID: 'LOG-L0', Date: addDays(t, -21), MemberID: mid, WeightKg: '77.6', BodyFatPct: '17.8', LiftName: 'Back Squat', LiftWeightKg: '90', WaterLiters: '3.1', EnergyScore: '4', Notes: 'Initial assessment' },
          { LogID: 'LOG-L1', Date: addDays(t, -10), MemberID: mid, WeightKg: '76.8', BodyFatPct: '17.4', LiftName: 'Bench Press', LiftWeightKg: '75', WaterLiters: '3.3', EnergyScore: '4', Notes: 'Clean bar speed' },
          { LogID: 'LOG-L2', Date: t, MemberID: mid, WeightKg: '75.9', BodyFatPct: '16.9', LiftName: 'Back Squat', LiftWeightKg: '97.5', WaterLiters: '3.5', EnergyScore: '5', Notes: 'Strong kinetic control & recovery' }
        ]
      };
    }

    const demoMembers = [
      { MemberID: 'GYM-1001', FullName: 'Rahul Sharma', Phone: '+919876543100', Email: 'rahul.sharma@example.com', Gender: 'Male', Age: '27', BloodGroup: 'O+', FitnessGoal: 'Strength & Hypertrophy', PlanID: 'PLN-04', PlanName: 'Platinum Annual', StartDate: addDays(t, -220), ExpiryDate: addDays(t, 145), TotalFee: '13500', PaidAmount: '13500', BalanceDue: '0', AssignedTrainer: 'Coach Arjun Singh', LockerNo: 'L-101', Status: 'ACTIVE', daysRemaining: 145, liveStatus: 'ACTIVE' },
      { MemberID: 'GYM-1002', FullName: 'Priya Nair', Phone: '+919876543137', Email: 'priya.nair@example.com', Gender: 'Female', Age: '25', BloodGroup: 'A+', FitnessGoal: 'Fat Loss & Conditioning', PlanID: 'PLN-02', PlanName: 'Quarterly Gold', StartDate: addDays(t, -28), ExpiryDate: addDays(t, 62), TotalFee: '4000', PaidAmount: '4000', BalanceDue: '0', AssignedTrainer: 'Coach Arjun Singh', LockerNo: 'L-102', Status: 'ACTIVE', daysRemaining: 62, liveStatus: 'ACTIVE' },
      { MemberID: 'GYM-1003', FullName: 'Amit Verma', Phone: '+919876543174', Email: 'amit.verma@example.com', Gender: 'Male', Age: '31', BloodGroup: 'B+', FitnessGoal: 'Muscle Gain', PlanID: 'PLN-03', PlanName: 'Half-Yearly Pro', StartDate: addDays(t, -92), ExpiryDate: addDays(t, 88), TotalFee: '7500', PaidAmount: '6000', BalanceDue: '1500', AssignedTrainer: 'Coach Arjun Singh', LockerNo: 'L-103', Status: 'ACTIVE', daysRemaining: 88, liveStatus: 'ACTIVE' },
      { MemberID: 'GYM-1009', FullName: 'Imran Khan', Phone: '+919876543396', Email: 'imran.khan@example.com', Gender: 'Male', Age: '26', BloodGroup: 'A+', FitnessGoal: 'Lean Muscle', PlanID: 'PLN-01', PlanName: 'Monthly Basic', StartDate: addDays(t, -25), ExpiryDate: addDays(t, 5), TotalFee: '1500', PaidAmount: '1500', BalanceDue: '0', AssignedTrainer: 'Coach Arjun Singh', LockerNo: 'L-109', Status: 'ACTIVE', daysRemaining: 5, liveStatus: 'EXPIRING_SOON' },
      { MemberID: 'GYM-1012', FullName: 'Meera Joshi', Phone: '+919876543507', Email: 'meera.joshi@example.com', Gender: 'Female', Age: '23', BloodGroup: 'AB+', FitnessGoal: 'Flexibility & Strength', PlanID: 'PLN-01', PlanName: 'Monthly Basic', StartDate: addDays(t, -33), ExpiryDate: addDays(t, -3), TotalFee: '1500', PaidAmount: '1000', BalanceDue: '500', AssignedTrainer: 'Coach Arjun Singh', LockerNo: 'L-112', Status: 'ACTIVE', daysRemaining: -3, liveStatus: 'EXPIRED' },
      { MemberID: 'GYM-1015', FullName: 'Karan Malhotra', Phone: '+919876543618', Email: 'karan.m@example.com', Gender: 'Male', Age: '29', BloodGroup: 'O-', FitnessGoal: 'Athletic Conditioning', PlanID: 'PLN-03', PlanName: 'Half-Yearly Pro', StartDate: addDays(t, -40), ExpiryDate: addDays(t, 140), TotalFee: '7500', PaidAmount: '7500', BalanceDue: '0', AssignedTrainer: 'Coach Riya Sen', LockerNo: 'L-115', Status: 'ACTIVE', daysRemaining: 140, liveStatus: 'ACTIVE' }
    ];

    const demoAttendance = [
      { AttendanceID: 'ATT-T001', Date: t, MemberID: 'GYM-1001', MemberName: 'Rahul Sharma', PlanName: 'Platinum Annual', CheckInTime: '06:15', CheckOutTime: '', DurationMins: '', AccessStatus: 'GRANTED', MarkedBy: 'reception' },
      { AttendanceID: 'ATT-T002', Date: t, MemberID: 'GYM-1002', MemberName: 'Priya Nair', PlanName: 'Quarterly Gold', CheckInTime: '06:40', CheckOutTime: '', DurationMins: '', AccessStatus: 'GRANTED', MarkedBy: 'reception' },
      { AttendanceID: 'ATT-T003', Date: t, MemberID: 'GYM-1003', MemberName: 'Amit Verma', PlanName: 'Half-Yearly Pro', CheckInTime: '05:55', CheckOutTime: '07:10', DurationMins: '75', AccessStatus: 'GRANTED', MarkedBy: 'reception' },
      { AttendanceID: 'ATT-T004', Date: t, MemberID: 'GYM-1015', MemberName: 'Karan Malhotra', PlanName: 'Half-Yearly Pro', CheckInTime: '07:05', CheckOutTime: '', DurationMins: '', AccessStatus: 'GRANTED', MarkedBy: 'reception' }
    ];

    const demoWorkouts = [{
      PlanAssignID: 'WP-001',
      MemberID: 'GYM-1001',
      TrainerUsername: 'trainer',
      WorkoutSplit: 'Mon: Heavy Push | Tue: Pull & Rear Delts | Wed: Squat & Quads | Fri: Upper Hypertrophy | Sat: Deadlifts & Core',
      DietNotes: '2,450 kcal/day · 160g protein · 3.5L water',
      TargetWeight: '75'
    }];

    const demoPt = [{
      SessionID: 'PT-2026-001',
      Date: t,
      MemberID: 'GYM-1001',
      MemberName: 'Rahul Sharma',
      TrainerUsername: 'trainer',
      TrainerName: 'Coach Arjun Singh',
      WorkoutFocus: 'Barbell Bench & Incline Press Progression',
      Notes: 'Clean tempo across 5 sets; +2.5kg next microcycle.',
      Status: 'COMPLETED'
    }];

    const demoLogs = [
      { LogID: 'LOG-000', Date: addDays(t, -21), MemberID: 'GYM-1001', WeightKg: '81.2', BodyFatPct: '18.4', LiftName: 'Deadlift', LiftWeightKg: '130', WaterLiters: '3.1', EnergyScore: '4', Notes: 'Baseline cycle start' },
      { LogID: 'LOG-001', Date: addDays(t, -14), MemberID: 'GYM-1001', WeightKg: '80.1', BodyFatPct: '17.9', LiftName: 'Back Squat', LiftWeightKg: '105', WaterLiters: '3.2', EnergyScore: '4', Notes: 'Clean depth' },
      { LogID: 'LOG-001B', Date: addDays(t, -7), MemberID: 'GYM-1001', WeightKg: '79.0', BodyFatPct: '17.3', LiftName: 'Bench Press', LiftWeightKg: '80', WaterLiters: '3.4', EnergyScore: '4', Notes: 'Controlled pause reps' },
      { LogID: 'LOG-002', Date: t, MemberID: 'GYM-1001', WeightKg: '78.2', BodyFatPct: '16.8', LiftName: 'Bench Press', LiftWeightKg: '82.5', WaterLiters: '3.6', EnergyScore: '5', Notes: '+7.5kg bench progression' }
    ];

    const demoWeekly = [
      { date: addDays(t, -6), count: 6 },
      { date: addDays(t, -5), count: 8 },
      { date: addDays(t, -4), count: 7 },
      { date: addDays(t, -3), count: 9 },
      { date: addDays(t, -2), count: 11 },
      { date: addDays(t, -1), count: 8 },
      { date: t, count: 10 }
    ];

    const demoTrainers = [
      { UserID: 'USR-03', Username: 'trainer', FullName: 'Coach Arjun Singh', Role: 'TRAINER', Specialization: 'Strength & Conditioning' },
      { UserID: 'USR-05', Username: 'riya', FullName: 'Coach Riya Sen', Role: 'TRAINER', Specialization: 'Athletic Conditioning' }
    ];

    if (role === 'TRAINER') {
      const scopedRaw = demoMembers.filter((m) => isTrainerMatch(m, forUser));
      const scopedMembers = scopedRaw.map(stripFinancialsFromMember);
      const scopedIds = new Set(scopedMembers.map((m) => m.MemberID));
      const scopedAtt = demoAttendance.filter((a) => scopedIds.has(a.MemberID));
      const scopedPlans = defaultPlans.map((p) => {
        const cp = { ...p };
        delete cp.Price;
        return cp;
      });
      return {
        settings: baseSettings,
        plans: scopedPlans,
        members: scopedMembers,
        trainers: demoTrainers,
        attendance: scopedAtt,
        weekly: demoWeekly,
        hourlyCrowd: { '06': 6, '07': 8, '08': 5, '09': 3, '17': 6, '18': 10, '19': 8, '20': 4 },
        insideCount: scopedAtt.filter((a) => !a.CheckOutTime).length,
        expiring: scopedMembers.filter((m) => m.liveStatus === 'EXPIRING_SOON'),
        expired: scopedMembers.filter((m) => m.liveStatus === 'EXPIRED'),
        workouts: demoWorkouts.filter((w) => scopedIds.has(w.MemberID)),
        pt: demoPt.filter((p) => scopedIds.has(p.MemberID)),
        memberLogs: demoLogs.filter((l) => scopedIds.has(l.MemberID)),
        kpis: {
          active: scopedMembers.filter((m) => m.liveStatus === 'ACTIVE').length,
          expiringCount: scopedMembers.filter((m) => m.liveStatus === 'EXPIRING_SOON').length,
          expiredCount: scopedMembers.filter((m) => m.liveStatus === 'EXPIRED').length,
          totalMembers: scopedMembers.length
        }
      };
    }

    const baseClubSnapshot = {
      settings: baseSettings,
      plans: defaultPlans,
      members: demoMembers,
      trainers: demoTrainers,
      attendance: demoAttendance,
      weekly: demoWeekly,
      hourlyCrowd: { '06': 6, '07': 8, '08': 5, '09': 3, '17': 6, '18': 10, '19': 8, '20': 4 },
      insideCount: demoAttendance.filter((a) => !a.CheckOutTime).length,
      expiring: demoMembers.filter((m) => m.liveStatus === 'EXPIRING_SOON'),
      expired: demoMembers.filter((m) => m.liveStatus === 'EXPIRED'),
      localFees: [
        { ReceiptNo: 'REC-2026-1001', Date: t, MemberID: 'GYM-1001', MemberName: 'Rahul Sharma', PlanName: 'Platinum Annual', AmountPaid: '13500', Discount: '0', PaymentMode: 'UPI', ReferenceNo: 'UPI-882910', BalanceAfter: '0', CollectedBy: 'reception' },
        { ReceiptNo: 'REC-2026-1002', Date: addDays(t, -2), MemberID: 'GYM-1003', MemberName: 'Amit Verma', PlanName: 'Half-Yearly Pro', AmountPaid: '6000', Discount: '0', PaymentMode: 'CARD', ReferenceNo: 'POS-5519', BalanceAfter: '1500', CollectedBy: 'reception' }
      ],
      kpis: {
        active: demoMembers.filter((m) => m.liveStatus === 'ACTIVE').length,
        expiringCount: demoMembers.filter((m) => m.liveStatus === 'EXPIRING_SOON').length,
        expiredCount: demoMembers.filter((m) => m.liveStatus === 'EXPIRED').length,
        totalMembers: demoMembers.length,
        monthRevenue: 48500,
        totalDue: demoMembers.reduce((sum, m) => sum + Number(m.BalanceDue || 0), 0)
      }
    };

    if (role === 'RECEPTIONIST') {
      return baseClubSnapshot;
    }

    return {
      ...baseClubSnapshot,
      workouts: demoWorkouts,
      pt: demoPt,
      memberLogs: demoLogs
    };
  }

  let D = Storage.get('gym_cache', null) || SessionStore.get('gym_cache', null) || buildDefaultBootstrap(S.user);

  const memberIndex = new Map();
  function rebuildMemberIndex() {
    memberIndex.clear();
    (D.members || []).forEach((m) => {
      if (m && m.MemberID) memberIndex.set(m.MemberID.toUpperCase(), m);
    });
    if (D.member && D.member.MemberID) {
      memberIndex.set(D.member.MemberID.toUpperCase(), D.member);
    }
    updateHeaderLiveIndicators();
  }

  const hasRole = (...roles) => Boolean(S.user && roles.includes(S.user.role));
  const saveQueue = () => Storage.set('gym_queue', S.queue);
  const gymName = () => (D.settings && D.settings.gym_name) || 'IronPulse Fitness Club';
  const findMember = (id) => (id ? memberIndex.get(String(id).toUpperCase()) || null : null);

  function getLogsForMember(memberId) {
    const localExtra = Storage.get('gym_local_logs_' + memberId, []);
    const serverLogs = (D.memberLogs || []).filter((l) => l.MemberID === memberId);
    const seen = new Set(serverLogs.map((l) => l.LogID));
    const merged = serverLogs.concat(localExtra.filter((l) => !seen.has(l.LogID)));
    return merged.sort((a, b) => String(a.Date).localeCompare(String(b.Date)));
  }

  function persistActiveCache(snapshot) {
    if (SessionStore.get('gym_token', '')) {
      SessionStore.set('gym_cache', snapshot);
    } else {
      Storage.set('gym_cache', snapshot);
    }
  }

  function applyBootstrapSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    D = snapshot;
    persistActiveCache(snapshot);
    rebuildMemberIndex();
    paintShellBranding();
    if (S.view) {
      renderCurrentView(S.view);
    }
  }

  function updateApiBadge() {
    const badge = $('#cfg-badge');
    const mobBadge = $('#mobile-api-status');
    if (badge) {
      if (S.url) {
        badge.textContent = 'Connected';
        badge.classList.remove('unset');
      } else {
        badge.textContent = 'Configure';
        badge.classList.add('unset');
      }
    }
    if (mobBadge) {
      mobBadge.textContent = S.url ? 'Cloud Ready' : 'Local Mode';
    }
  }

  /* ==========================================================================
     2. CROWD TELEMETRY & NOTIFICATIONS CONTROLLER
     ========================================================================== */

  function getCrowdStatus() {
    const inside = Number(D.insideCount ?? (D.attendance || []).filter((a) => !a.CheckOutTime).length);
    if (inside >= 15) return { inside, label: 'Peak Rush', cls: 'peak', pct: Math.min(100, Math.round((inside / 24) * 100)), advice: 'High floor traffic right now' };
    if (inside >= 7) return { inside, label: 'Balanced Flow', cls: 'mod', pct: Math.round((inside / 24) * 100), advice: 'Steady equipment availability' };
    return { inside, label: 'Calm & Focused', cls: '', pct: Math.max(18, Math.round(((inside || 4) / 24) * 100)), advice: 'Optimal window for uninterrupted sets' };
  }

  function buildAlertsList() {
    const items = [];
    if (!S.user) return items;

    if (S.user.role === 'MEMBER') {
      const m = D.member;
      if (m) {
        if (m.daysRemaining <= 7) {
          items.push({
            tone: m.daysRemaining < 0 ? 'EXPIRED' : 'EXPIRING_SOON',
            title: m.daysRemaining < 0 ? `Membership Overdue (${Math.abs(m.daysRemaining)}d)` : `Plan Expires in ${m.daysRemaining} Days`,
            sub: `${m.PlanName} · Valid until ${m.ExpiryDate}`,
            go: 'mypass'
          });
        }
        if (Number(m.BalanceDue || 0) > 0) {
          items.push({
            tone: 'DUE',
            title: `Pending Fee Balance: ${cur(m.BalanceDue)}`,
            sub: 'Visit front desk to settle and print 80mm receipt',
            go: 'mypass'
          });
        }
        const visits = (D.attendanceHistory || []).length;
        items.push({
          tone: 'ACTIVE',
          title: `${visits} Verified Check-Ins`,
          sub: 'Open AI Coach & Lab to log body weight or a lift PR',
          go: 'progress'
        });
      }
      return items;
    }

    (D.expired || []).slice(0, 4).forEach((m) => {
      items.push({
        tone: 'EXPIRED',
        title: `${m.FullName} (${m.MemberID})`,
        sub: `Expired ${Math.abs(m.daysRemaining)} days ago (${m.ExpiryDate})`,
        memberId: m.MemberID,
        action: hasRole('ADMIN', 'RECEPTIONIST') ? 'renew' : 'members'
      });
    });
    (D.expiring || []).slice(0, 4).forEach((m) => {
      items.push({
        tone: 'EXPIRING_SOON',
        title: `${m.FullName} (${m.MemberID})`,
        sub: `Expires in ${m.daysRemaining} day(s) (${m.ExpiryDate})`,
        memberId: m.MemberID,
        action: hasRole('ADMIN', 'RECEPTIONIST') ? 'renew' : 'members'
      });
    });
    return items;
  }

  function updateHeaderLiveIndicators() {
    const crowd = getCrowdStatus();
    const insideBadge = $('#nav-inside-count');
    if (insideBadge) insideBadge.textContent = String(crowd.inside);
    $$('.js-inside-count').forEach((el) => { el.textContent = String(crowd.inside); });

    const crowdChip = $('#header-crowd-chip');
    if (crowdChip) {
      const sp = crowdChip.querySelector('span');
      if (sp) sp.textContent = `${crowd.label} · ${crowd.inside} Inside`;
    }

    const alerts = buildAlertsList();
    const alertBadge = $('#alert-badge');
    if (alertBadge) {
      const urgentCount = S.user && S.user.role === 'MEMBER'
        ? alerts.filter((a) => a.tone !== 'ACTIVE').length
        : alerts.length;
      alertBadge.textContent = String(urgentCount);
      alertBadge.classList.toggle('hide', urgentCount === 0);
    }
  }

  function renderAlertsPopover() {
    const pop = $('#alerts-pop');
    if (!pop) return;
    const alerts = buildAlertsList();
    pop.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <strong style="font-size:13.5px;font-weight:700">Notifications &amp; Radar</strong>
        <span class="mute" style="font-size:11px">${alerts.length} item(s)</span>
      </div>
      ${alerts.length
        ? `<div style="display:flex;flex-direction:column;gap:7px">
             ${alerts.map((a, i) => `
               <button type="button" class="cmd-item" data-alert-idx="${i}">
                 <div>
                   <div style="font-weight:600;font-size:12.5px">${esc(a.title)}</div>
                   <small class="mute">${esc(a.sub)}</small>
                 </div>
                 ${pill(a.tone)}
               </button>`).join('')}
           </div>`
        : `<p class="mute" style="padding:16px 6px;text-align:center">All clear — zero urgent renewal alerts.</p>`}
    `;

    $$('[data-alert-idx]', pop).forEach((btn) => {
      btn.onclick = () => {
        const item = alerts[Number(btn.dataset.alertIdx)];
        pop.classList.add('hide');
        $('#btn-alerts').setAttribute('aria-expanded', 'false');
        if (!item) return;
        if (item.go) navigateTo(item.go);
        else if (item.action === 'renew') openMemberModal('renew', item.memberId);
        else navigateTo('members');
      };
    });
  }

  /* ==========================================================================
     3. FAST API CLIENT (SWR, Deduplication & Offline Queue)
     ========================================================================== */

  const OFFLINE_QUEUEABLE = ['check_in', 'check_out', 'collect_fee'];
  let activeSyncCount = 0;
  let inflightBootstrap = null;

  function setSyncActivity(active) {
    activeSyncCount = Math.max(0, activeSyncCount + (active ? 1 : -1));
    const icon = $('#sync-icon');
    const syncPill = $('#pill-sync');
    if (icon) icon.classList.toggle('spinning', activeSyncCount > 0);
    if (syncPill) syncPill.classList.toggle('syncing', activeSyncCount > 0);
  }

  function updateConnectionPills(online, latencyMs) {
    if (latencyMs) S.lastLatency = latencyMs;
    const apiPill = $('#pill-api');
    const syncPill = $('#pill-sync');
    const qrPill = $('#pill-qr');

    if (apiPill) {
      apiPill.classList.toggle('off', !online);
      const sp = apiPill.querySelector('span');
      if (sp) sp.textContent = online ? `API ${S.lastLatency}ms` : 'API Offline';
    }
    if (syncPill) {
      syncPill.classList.toggle('off', !online);
      const sp = syncPill.querySelector('span');
      if (sp) {
        sp.textContent = S.queue.length > 0
          ? `Queue (${S.queue.length})`
          : (online ? 'Synced' : 'Cached');
      }
    }
    if (qrPill) {
      qrPill.classList.toggle('off', !online);
      const sp = qrPill.querySelector('span');
      if (sp) sp.textContent = online ? 'QR Ready' : 'QR Queued';
    }
  }

  const LOCAL_ACTION_PERMS = {
    get_bootstrap: ['ADMIN', 'RECEPTIONIST', 'TRAINER', 'MEMBER'],
    scan_member: ['ADMIN', 'RECEPTIONIST', 'TRAINER'],
    check_in: ['ADMIN', 'RECEPTIONIST'],
    check_out: ['ADMIN', 'RECEPTIONIST'],
    save_member: ['ADMIN', 'RECEPTIONIST'],
    delete_member: ['ADMIN'],
    collect_fee: ['ADMIN', 'RECEPTIONIST'],
    get_fees: ['ADMIN', 'RECEPTIONIST'],
    save_plan: ['ADMIN'],
    save_workout_plan: ['ADMIN', 'TRAINER'],
    save_pt_session: ['ADMIN', 'TRAINER'],
    save_member_log: ['ADMIN', 'TRAINER', 'MEMBER'],
    get_users: ['ADMIN'],
    save_user: ['ADMIN'],
    update_settings: ['ADMIN'],
    logout: ['ADMIN', 'RECEPTIONIST', 'TRAINER', 'MEMBER']
  };

  function recomputeLocalClubAggregates() {
    if (!D || !Array.isArray(D.members)) return;
    const alertWindow = Number((D.settings && D.settings.expiry_alert_days) || 7);
    D.members.forEach((m) => {
      const live = computeMemberLiveFields(m.ExpiryDate, alertWindow);
      m.daysRemaining = live.daysRemaining;
      m.liveStatus = live.liveStatus;
    });
    D.expiring = D.members.filter((m) => m.liveStatus === 'EXPIRING_SOON');
    D.expired = D.members.filter((m) => m.liveStatus === 'EXPIRED');
    D.insideCount = (D.attendance || []).filter((a) => !a.CheckOutTime).length;
    if (D.kpis) {
      D.kpis.active = D.members.filter((m) => m.liveStatus === 'ACTIVE').length;
      D.kpis.expiringCount = D.expiring.length;
      D.kpis.expiredCount = D.expired.length;
      D.kpis.totalMembers = D.members.length;
      if (S.user && (S.user.role === 'ADMIN' || S.user.role === 'RECEPTIONIST')) {
        D.kpis.totalDue = D.members.reduce((sum, m) => sum + Number(m.BalanceDue || 0), 0);
      }
    }
  }

  function handleLocalApiAction(action, payload = {}) {
    if (!S.user) throw new Error('Session required.');
    const allowed = LOCAL_ACTION_PERMS[action];
    if (!allowed || !allowed.includes(S.user.role)) {
      throw new Error(`Role "${S.user.role}" does not have permission for "${action}".`);
    }

    const t = todayStr();

    if (action === 'get_bootstrap') {
      return D;
    }

    if (action === 'logout') {
      return { success: true };
    }

    if (action === 'scan_member') {
      const hit = findLocalMemberByQuery(String(payload.query || '').trim());
      if (!hit) throw new Error(`No active member matched "${payload.query || ''}".`);
      if (S.user.role === 'TRAINER' && !isTrainerMatch(hit, S.user)) {
        throw new Error('Trainers can only look up members assigned to them.');
      }
      const openRow = (D.attendance || []).find((a) => a.MemberID === hit.MemberID && !a.CheckOutTime);
      return {
        success: true,
        member: S.user.role === 'TRAINER' ? stripFinancialsFromMember(hit) : hit,
        daysRemaining: hit.daysRemaining,
        status: hit.liveStatus,
        inside: Boolean(openRow),
        activeAttendanceId: openRow ? openRow.AttendanceID : '',
        balanceDue: S.user.role === 'TRAINER' ? 0 : Number(hit.BalanceDue || 0)
      };
    }

    if (action === 'check_in') {
      const m = findMember(payload.memberId);
      if (!m) throw new Error('Member not found.');
      if (m.liveStatus === 'EXPIRED' && !payload.allowExpiredOverride) {
        throw new Error('Membership is EXPIRED. Renewal or explicit override required.');
      }
      const existing = (D.attendance || []).find((a) => a.MemberID === m.MemberID && !a.CheckOutTime);
      if (!existing) {
        D.attendance = [{
          AttendanceID: 'ATT-' + Date.now(),
          Date: t,
          MemberID: m.MemberID,
          MemberName: m.FullName,
          PlanName: m.PlanName,
          CheckInTime: nowTimeStr(),
          CheckOutTime: '',
          DurationMins: '',
          AccessStatus: m.liveStatus === 'EXPIRED' ? 'OVERRIDE_EXPIRED' : 'GRANTED',
          MarkedBy: S.user.username
        }, ...(D.attendance || [])];
      }
      recomputeLocalClubAggregates();
      persistActiveCache(D);
      return { success: true, bootstrap: D };
    }

    if (action === 'check_out') {
      const outClock = nowTimeStr();
      let durationMins = 45;
      (D.attendance || []).forEach((a) => {
        if (!a.CheckOutTime && ((payload.attendanceId && a.AttendanceID === payload.attendanceId) || (payload.memberId && a.MemberID === payload.memberId))) {
          a.CheckOutTime = outClock;
          a.DurationMins = a.DurationMins || '45';
          durationMins = Number(a.DurationMins);
        }
      });
      recomputeLocalClubAggregates();
      persistActiveCache(D);
      return { success: true, durationMins, bootstrap: D };
    }

    if (action === 'save_member') {
      const mode = payload.mode || 'new';
      const members = D.members || (D.members = []);
      const plan = (D.plans || []).find((p) => p.PlanID === payload.planId) || (D.plans && D.plans[0]) || { PlanID: 'PLN-01', PlanName: 'Monthly Basic', DurationDays: '30', Price: '1500' };
      let target = mode !== 'new' ? members.find((x) => x.MemberID === payload.memberId) : null;

      if (mode === 'edit') {
        if (!target) throw new Error('Member record not found.');
        Object.assign(target, {
          FullName: String(payload.fullName || target.FullName).trim(),
          Phone: String(payload.phone || target.Phone).trim(),
          Email: String(payload.email || '').trim(),
          Gender: payload.gender || target.Gender,
          Age: String(payload.age || target.Age),
          BloodGroup: payload.bloodGroup || target.BloodGroup,
          EmergencyContact: String(payload.emergencyContact || '').trim(),
          FitnessGoal: String(payload.fitnessGoal || target.FitnessGoal).trim(),
          AssignedTrainer: payload.assignedTrainer || target.AssignedTrainer,
          LockerNo: String(payload.lockerNo || '').trim()
        });
        recomputeLocalClubAggregates();
        persistActiveCache(D);
        return { success: true, member: target, bootstrap: D };
      }

      const startDate = payload.startDate || t;
      const expiryDate = addDays(startDate, Number(plan.DurationDays || 30));
      const prevDue = mode === 'renew' && target ? Number(target.BalanceDue || 0) : 0;
      const totalFee = Number(plan.Price || 0) + prevDue;
      const paidNow = Math.max(0, Number(payload.paid || 0));
      const balanceAfter = Math.max(0, totalFee - paidNow);

      if (mode === 'new') {
        const maxNum = members.reduce((mx, m) => Math.max(mx, Number(String(m.MemberID).replace(/\D/g, '')) || 1000), 1015);
        target = {
          MemberID: `GYM-${maxNum + 1}`,
          FullName: String(payload.fullName || '').trim(),
          Phone: String(payload.phone || '').trim(),
          Email: String(payload.email || '').trim(),
          Gender: payload.gender || 'Male',
          Age: String(payload.age || '26'),
          BloodGroup: payload.bloodGroup || 'O+',
          EmergencyContact: String(payload.emergencyContact || '').trim(),
          FitnessGoal: String(payload.fitnessGoal || 'Strength & Conditioning').trim(),
          PlanID: plan.PlanID,
          PlanName: plan.PlanName,
          StartDate: startDate,
          ExpiryDate: expiryDate,
          TotalFee: String(totalFee),
          PaidAmount: String(paidNow),
          BalanceDue: String(balanceAfter),
          AssignedTrainer: payload.assignedTrainer || 'Coach Arjun Singh',
          LockerNo: String(payload.lockerNo || '').trim(),
          Status: 'ACTIVE'
        };
        members.unshift(target);
      } else if (target) {
        Object.assign(target, {
          FullName: String(payload.fullName || target.FullName).trim(),
          Phone: String(payload.phone || target.Phone).trim(),
          Email: String(payload.email || target.Email || '').trim(),
          PlanID: plan.PlanID,
          PlanName: plan.PlanName,
          StartDate: startDate,
          ExpiryDate: expiryDate,
          TotalFee: String(totalFee),
          PaidAmount: String(paidNow),
          BalanceDue: String(balanceAfter),
          AssignedTrainer: payload.assignedTrainer || target.AssignedTrainer,
          LockerNo: String(payload.lockerNo || target.LockerNo || '').trim(),
          Status: 'ACTIVE'
        });
      }

      let receipt = null;
      if (paidNow > 0 && target) {
        receipt = {
          ReceiptNo: `REC-${t.slice(0, 4)}-${String(Date.now()).slice(-4)}`,
          Date: t,
          MemberID: target.MemberID,
          MemberName: target.FullName,
          PlanName: plan.PlanName,
          AmountPaid: String(paidNow),
          Discount: '0',
          PaymentMode: payload.paymentMode || 'UPI',
          ReferenceNo: String(payload.referenceNo || '').trim(),
          BalanceAfter: String(balanceAfter),
          CollectedBy: S.user.username
        };
        D.localFees = [receipt, ...(D.localFees || [])];
        if (S.fees) S.fees = [receipt, ...S.fees];
        if (D.kpis) D.kpis.monthRevenue = Number(D.kpis.monthRevenue || 0) + paidNow;
      }

      recomputeLocalClubAggregates();
      persistActiveCache(D);
      return { success: true, member: target, receipt, bootstrap: D };
    }

    if (action === 'delete_member') {
      D.members = (D.members || []).filter((m) => m.MemberID !== payload.memberId);
      recomputeLocalClubAggregates();
      persistActiveCache(D);
      return { success: true, bootstrap: D };
    }

    if (action === 'collect_fee') {
      const m = (D.members || []).find((x) => x.MemberID === payload.memberId);
      if (!m) throw new Error('Member not found.');
      const maxDisc = S.user.role === 'ADMIN' ? 100 : 15;
      const pct = clamp(Number(payload.discountPct || 0), 0, maxDisc);
      const bal = Number(m.BalanceDue || 0);
      const discAmt = Math.round((bal * pct) / 100);
      const paid = Math.max(0, Number(payload.amount || 0));
      const after = Math.max(0, bal - paid - discAmt);

      m.PaidAmount = String(Number(m.PaidAmount || 0) + paid);
      m.BalanceDue = String(after);

      const receipt = {
        ReceiptNo: `REC-${t.slice(0, 4)}-${String(Date.now()).slice(-4)}`,
        Date: t,
        MemberID: m.MemberID,
        MemberName: m.FullName,
        PlanName: m.PlanName,
        AmountPaid: String(paid),
        Discount: String(discAmt),
        PaymentMode: payload.mode || 'UPI',
        ReferenceNo: String(payload.reference || '').trim(),
        BalanceAfter: String(after),
        CollectedBy: S.user.username
      };
      D.localFees = [receipt, ...(D.localFees || [])];
      if (D.kpis) D.kpis.monthRevenue = Number(D.kpis.monthRevenue || 0) + paid;
      recomputeLocalClubAggregates();
      persistActiveCache(D);
      return { success: true, receipt, bootstrap: D };
    }

    if (action === 'get_fees') {
      const all = D.localFees || S.fees || [];
      const rows = all.filter((f) => {
        if (payload.from && f.Date < payload.from) return false;
        if (payload.to && f.Date > payload.to) return false;
        return true;
      });
      return { success: true, fees: rows };
    }

    if (action === 'save_plan') {
      const plans = D.plans || (D.plans = []);
      let p = payload.planId ? plans.find((x) => x.PlanID === payload.planId) : null;
      if (p) {
        Object.assign(p, {
          PlanName: String(payload.planName || p.PlanName).trim(),
          DurationDays: String(payload.durationDays || p.DurationDays),
          Price: String(payload.price || p.Price),
          PTSessionsIncluded: String(payload.ptSessions ?? p.PTSessionsIncluded ?? '0'),
          Status: payload.status || p.Status,
          Description: String(payload.description || '').trim()
        });
      } else {
        plans.push({
          PlanID: `PLN-0${plans.length + 1}`,
          PlanName: String(payload.planName || '').trim(),
          DurationDays: String(payload.durationDays || '30'),
          Price: String(payload.price || '1500'),
          PTSessionsIncluded: String(payload.ptSessions || '0'),
          Status: payload.status || 'ACTIVE',
          Description: String(payload.description || '').trim()
        });
      }
      persistActiveCache(D);
      return { success: true, bootstrap: D };
    }

    if (action === 'save_workout_plan') {
      const m = findMember(payload.memberId);
      if (!m) throw new Error('Member not found.');
      if (S.user.role === 'TRAINER' && !isTrainerMatch(m, S.user)) {
        throw new Error('Trainers can only update plans for assigned athletes.');
      }
      const workouts = D.workouts || (D.workouts = []);
      let wp = workouts.find((w) => w.MemberID === payload.memberId);
      if (wp) {
        wp.WorkoutSplit = String(payload.workoutSplit || '').trim();
        wp.DietNotes = String(payload.dietNotes || '').trim();
        wp.TargetWeight = String(payload.targetWeight || '').trim();
      } else {
        workouts.push({
          PlanAssignID: 'WP-' + Date.now(),
          MemberID: payload.memberId,
          TrainerUsername: S.user.username,
          WorkoutSplit: String(payload.workoutSplit || '').trim(),
          DietNotes: String(payload.dietNotes || '').trim(),
          TargetWeight: String(payload.targetWeight || '').trim()
        });
      }
      persistActiveCache(D);
      return { success: true, bootstrap: D };
    }

    if (action === 'save_pt_session') {
      const m = findMember(payload.memberId);
      if (!m) throw new Error('Member not found.');
      if (S.user.role === 'TRAINER' && !isTrainerMatch(m, S.user)) {
        throw new Error('Trainers can only log PT sessions for assigned athletes.');
      }
      const pt = D.pt || (D.pt = []);
      pt.unshift({
        SessionID: 'PT-' + String(Date.now()).slice(-5),
        Date: payload.date || t,
        MemberID: m.MemberID,
        MemberName: m.FullName,
        TrainerUsername: S.user.username,
        TrainerName: S.user.fullName,
        WorkoutFocus: String(payload.focus || '').trim(),
        Notes: String(payload.notes || '').trim(),
        Status: 'COMPLETED'
      });
      persistActiveCache(D);
      return { success: true, bootstrap: D };
    }

    if (action === 'save_member_log') {
      const targetId = S.user.role === 'MEMBER'
        ? (D.member && D.member.MemberID)
        : payload.memberId;
      const logs = D.memberLogs || (D.memberLogs = []);
      logs.push({
        LogID: 'LOG-' + Date.now(),
        Date: payload.date || t,
        MemberID: targetId,
        WeightKg: payload.weightKg || '',
        BodyFatPct: payload.bodyFatPct || '',
        LiftName: payload.liftWeightKg ? payload.liftName : '',
        LiftWeightKg: payload.liftWeightKg || '',
        WaterLiters: payload.waterLiters || '',
        EnergyScore: payload.energyScore || '4',
        Notes: payload.notes || ''
      });
      persistActiveCache(D);
      return { success: true, bootstrap: D };
    }

    if (action === 'get_users') {
      if (!S.users.length) {
        S.users = [...BUILTIN_DEMO_ACCOUNTS, ...getLocalUsers()].map((u, idx) => ({
          UserID: u.userId || `USR-0${idx + 1}`,
          Username: u.username,
          FullName: u.fullName,
          PIN: '****',
          Role: u.role,
          LinkedMemberID: u.linkedMemberId || '',
          Specialization: u.specialization || '',
          ShiftTiming: u.shiftTiming || '',
          Status: u.status || 'ACTIVE',
          LastLogin: new Date().toISOString()
        }));
      }
      return { success: true, users: S.users, logs: S.logs || [] };
    }

    if (action === 'save_user') {
      if (!S.users.length) handleLocalApiAction('get_users');
      const existing = payload.userId ? S.users.find((u) => u.UserID === payload.userId) : null;
      if (existing) {
        Object.assign(existing, {
          FullName: String(payload.fullName || existing.FullName).trim(),
          Username: String(payload.username || existing.Username).trim().toLowerCase(),
          Role: payload.role || existing.Role,
          Status: payload.status || existing.Status,
          LinkedMemberID: payload.linkedMemberId || '',
          Specialization: String(payload.specialization || '').trim(),
          ShiftTiming: String(payload.shiftTiming || '').trim()
        });
        if (payload.pin) setPinOverride(existing.Username, payload.pin);
      } else {
        const nextId = `USR-${S.users.length + 10}`;
        const uname = String(payload.username || '').trim().toLowerCase();
        S.users.push({
          UserID: nextId,
          FullName: String(payload.fullName || '').trim(),
          Username: uname,
          PIN: '****',
          Role: payload.role || 'TRAINER',
          Status: payload.status || 'ACTIVE',
          LinkedMemberID: payload.linkedMemberId || '',
          Specialization: String(payload.specialization || '').trim(),
          ShiftTiming: String(payload.shiftTiming || '').trim(),
          LastLogin: ''
        });
        const localUsers = getLocalUsers();
        localUsers.push({
          userId: nextId,
          username: uname,
          fullName: String(payload.fullName || '').trim(),
          pin: String(payload.pin || '1234'),
          role: payload.role || 'TRAINER',
          linkedMemberId: payload.linkedMemberId || ''
        });
        saveLocalUsers(localUsers);
      }
      return { success: true, users: S.users, bootstrap: D };
    }

    if (action === 'update_settings') {
      D.settings = { ...(D.settings || {}), ...(payload.settings || {}) };
      recomputeLocalClubAggregates();
      persistActiveCache(D);
      return { success: true, bootstrap: D };
    }

    return { success: true, bootstrap: D };
  }

  async function apiCall(action, payload = {}, options = {}) {
    if (String(S.token || '').startsWith('LOCAL_') && !['login', 'signup', 'forgot_password', 'setup'].includes(action)) {
      return handleLocalApiAction(action, payload);
    }

    if (!S.url) {
      throw new Error('Configure the Apps Script Web App URL under "Cloud API" first.');
    }

    setSyncActivity(true);
    const t0 = performance.now();
    try {
      const response = await fetch(S.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          ...payload,
          action,
          token: S.token
        })
      });

      const data = await response.json();
      const elapsed = Math.max(1, Math.round(performance.now() - t0));
      updateConnectionPills(true, elapsed);

      if (data.authorized === false) {
        if (data.code === 'SESSION' && !['login', 'signup', 'forgot_password'].includes(action)) {
          if (String(S.token || '').startsWith('LOCAL_')) {
            return { localSession: true };
          }
          logout(true);
          throw new Error('Your session expired. Please sign in again.');
        }
        throw new Error(data.error || 'Unauthorized or insufficient permissions.');
      }

      if (data.success === false) {
        throw new Error(data.error || 'API request failed.');
      }

      return data;
    } catch (err) {
      const isNetworkFailure = err instanceof TypeError || /Failed to fetch|NetworkError/i.test(String(err.message));
      if (isNetworkFailure) {
        updateConnectionPills(false, 0);
        if (OFFLINE_QUEUEABLE.includes(action) && !options.noQueue) {
          const cleanPayload = { ...payload };
          delete cleanPayload.includeBootstrap;
          S.queue.push({ action, payload: cleanPayload, queuedAt: new Date().toISOString() });
          saveQueue();
          updateConnectionPills(false, 0);
          toast(`Offline: ${action.replace('_', ' ')} queued (${S.queue.length} pending)`);
          return { queued: true };
        }
        throw new Error('Unable to reach Apps Script Web App. Check connection or deployment URL.');
      }
      throw err;
    } finally {
      setSyncActivity(false);
    }
  }

  async function refreshBootstrap(silent = false) {
    if (String(S.token || '').startsWith('LOCAL_')) return;
    if (inflightBootstrap) return inflightBootstrap;
    inflightBootstrap = (async () => {
      try {
        const fresh = await apiCall('get_bootstrap', {}, { noQueue: true });
        if (fresh && !fresh.localSession) applyBootstrapSnapshot(fresh);
      } catch (err) {
        if (!/Unable to reach/i.test(err.message)) throw err;
        if (!silent) toast('Offline mode: showing cached data.', 'err');
      } finally {
        inflightBootstrap = null;
      }
    })();
    return inflightBootstrap;
  }

  async function hydrateOrRefresh(res) {
    if (res && res.bootstrap) {
      applyBootstrapSnapshot(res.bootstrap);
    } else if (!res || (!res.queued && !res.localSession)) {
      await refreshBootstrap(true);
    }
  }

  async function flushOfflineQueue() {
    if (!S.queue.length || !S.token || String(S.token).startsWith('LOCAL_') || !navigator.onLine) return;
    const pending = S.queue.splice(0);
    saveQueue();
    let syncedCount = 0;

    for (const item of pending) {
      try {
        await apiCall(item.action, item.payload, { noQueue: true });
        syncedCount++;
      } catch (err) {
        if (err instanceof TypeError || /Unable to reach/i.test(err.message)) {
          S.queue.push(item);
        } else {
          toast(`Sync skipped (${item.action}): ${err.message}`, 'err');
        }
      }
    }

    saveQueue();
    updateConnectionPills(navigator.onLine, S.lastLatency);
    if (syncedCount > 0) {
      toast(`Synced ${syncedCount} queued offline action(s) to Google Sheets.`);
      await refreshBootstrap(true);
    }
  }

  /* ==========================================================================
     4. FULL-STACK 3-SCREEN AUTHENTICATION (SIGN IN · SIGN UP · FORGOT PIN)
     ========================================================================== */

  const BUILTIN_DEMO_ACCOUNTS = [
    { userId: 'USR-01', username: 'admin', fullName: 'Vikramaditya Rao', pin: '1234', role: 'ADMIN', linkedMemberId: '' },
    { userId: 'USR-02', username: 'reception', fullName: 'Neha Kapoor', pin: '2222', role: 'RECEPTIONIST', linkedMemberId: '' },
    { userId: 'USR-03', username: 'trainer', fullName: 'Coach Arjun Singh', pin: '3333', role: 'TRAINER', linkedMemberId: '' },
    { userId: 'USR-04', username: 'member', fullName: 'Rahul Sharma', pin: '4444', role: 'MEMBER', linkedMemberId: 'GYM-1001', email: 'rahul.sharma@example.com' }
  ];

  function getLocalUsers() {
    return Storage.get('gym_local_users', []);
  }

  function saveLocalUsers(list) {
    Storage.set('gym_local_users', list);
  }

  function getPinOverrides() {
    return Storage.get('gym_local_pin_overrides', {});
  }

  function setPinOverride(username, newPin) {
    const map = getPinOverrides();
    map[String(username).toLowerCase()] = String(newPin);
    Storage.set('gym_local_pin_overrides', map);
  }

  function switchAuthScreen(screenName) {
    S.authScreen = screenName;
    const screens = ['signin', 'signup', 'forgot'];
    screens.forEach((sc) => {
      const el = $('#auth-screen-' + sc);
      if (el) el.hidden = sc !== screenName;
    });

    const tabsWrap = $('#auth-tabs-wrap');
    if (tabsWrap) {
      tabsWrap.hidden = screenName === 'forgot';
    }

    $$('#auth-tabs .auth-tab').forEach((tab) => {
      const active = tab.dataset.authGo === screenName;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });

    // Clear error banners
    ['#login-err', '#signup-err', '#forgot-err'].forEach((sel) => {
      const el = $(sel);
      if (el) {
        el.textContent = '';
        el.classList.remove('ok');
      }
    });

    if (screenName === 'forgot') {
      resetForgotWizard();
    }

    // Move focus to first interactive input of the newly revealed screen
    const activePanel = $('#auth-screen-' + screenName);
    if (activePanel) {
      const firstInp = $('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"])', activePanel);
      if (firstInp) setTimeout(() => firstInp.focus({ preventScroll: true }), 40);
    }
  }

  function resetForgotWizard() {
    S.forgotStage = 1;
    S.recoveryToken = '';
    S.recoveryDemoOtp = '';
    S.recoveryUsername = '';
    const s1 = $('#fg-stage-1');
    const s2 = $('#fg-stage-2');
    if (s1) s1.hidden = false;
    if (s2) s2.hidden = true;
    const badge = $('#fg-step-badge');
    if (badge) badge.textContent = 'Step 1 of 2';
    const sub = $('#forgot-sub');
    if (sub) sub.textContent = 'Enter your username, Member ID, or registered email to receive a 6-digit recovery code.';
    const btnTxt = $('#forgot-submit-txt');
    if (btnTxt) btnTxt.textContent = 'Send Verification Code';
    const otpInp = $('#fg-otp');
    const newPinInp = $('#fg-new-pin');
    if (otpInp) { otpInp.value = ''; otpInp.required = false; }
    if (newPinInp) { newPinInp.value = ''; newPinInp.required = false; }
  }

  function paintPinDots() {
    const pinInput = $('#l-pin');
    if (pinInput && pinInput.value !== S.pin) {
      pinInput.value = S.pin;
    }
    $$('#pin-dots i').forEach((dot, idx) => {
      dot.classList.toggle('f', idx < S.pin.length);
    });
    const st = $('#pin-status');
    if (st) {
      st.textContent = S.pin.length ? `${S.pin.length} Digits Entered` : 'Touch PIN Keypad';
    }
  }

  function tryLocalAuthMatch(rawIdentifier, secret) {
    const cleanId = String(rawIdentifier || '').trim().toLowerCase();
    const overrides = getPinOverrides();
    const pool = [...getLocalUsers(), ...BUILTIN_DEMO_ACCOUNTS];
    const hit = pool.find((u) =>
      String(u.username || '').toLowerCase() === cleanId ||
      (u.linkedMemberId && String(u.linkedMemberId).toLowerCase() === cleanId) ||
      (u.email && String(u.email).toLowerCase() === cleanId)
    );
    if (!hit) return null;
    const expectedPin = overrides[hit.username.toLowerCase()] ?? hit.pin;
    if (String(expectedPin) !== String(secret)) return null;
    return hit;
  }

  async function completeSessionLogin(token, user, bootstrapData) {
    S.token = token;
    S.user = user;
    S.scan = null;
    S.ptMember = '';
    S.labMember = '';
    S.fees = null;
    S.feesKey = '';
    S.users = [];
    S.logs = [];
    S.search = '';
    S.filter = 'ALL';

    const rememberEl = $('#l-remember');
    const persist = !rememberEl || rememberEl.checked;
    const nextBootstrap = bootstrapData || buildDefaultBootstrap(user);
    D = nextBootstrap;

    if (persist) {
      Storage.set('gym_token', S.token);
      Storage.set('gym_user', S.user);
      Storage.set('gym_cache', nextBootstrap);
      SessionStore.del('gym_token');
      SessionStore.del('gym_user');
      SessionStore.del('gym_cache');
    } else {
      SessionStore.set('gym_token', S.token);
      SessionStore.set('gym_user', S.user);
      SessionStore.set('gym_cache', nextBootstrap);
      Storage.del('gym_token');
      Storage.del('gym_user');
      Storage.del('gym_cache');
    }
    Storage.del('gym_fees_cache');

    rebuildMemberIndex();
    S.pin = '';
    paintPinDots();
    await mountWorkspace(Boolean(bootstrapData));
  }

  async function submitLogin(ev) {
    if (ev) ev.preventDefault();
    const userInp = $('#l-user');
    const pinInp = $('#l-pin');
    const errEl = $('#login-err');
    errEl.textContent = '';
    errEl.classList.remove('ok');

    const rawUser = userInp.value.trim();
    const secret = pinInp.value.trim() || S.pin;
    S.pin = secret;

    if (!rawUser) {
      errEl.textContent = 'Please enter your username or Member ID.';
      userInp.focus();
      return;
    }
    if (!secret || secret.length < 4) {
      errEl.textContent = 'Enter your security PIN or password (at least 4 characters).';
      pinInp.focus();
      return;
    }

    // Map GYM-1001 alias to member username if needed
    const normalizedUsername = rawUser.toUpperCase() === 'GYM-1001' ? 'member' : rawUser;

    // Check if user has a local signup or locally reset PIN first
    const localUsers = getLocalUsers();
    const overrides = getPinOverrides();
    const localCustomHit = localUsers.find((u) =>
      u.username.toLowerCase() === normalizedUsername.toLowerCase() ||
      (u.linkedMemberId && u.linkedMemberId.toLowerCase() === normalizedUsername.toLowerCase()) ||
      (u.email && u.email.toLowerCase() === normalizedUsername.toLowerCase())
    );
    const hasLocalOverride = overrides[normalizedUsername.toLowerCase()] !== undefined;

    const btn = $('#signin');
    const prevHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span>Authenticating…</span><span class="btn-arrow-circle" aria-hidden="true">⋯</span>';

    try {
      if (localCustomHit || hasLocalOverride) {
        const localMatch = tryLocalAuthMatch(normalizedUsername, secret);
        if (localMatch) {
          const snap = buildDefaultBootstrap(localMatch);
          await completeSessionLogin('LOCAL_' + Date.now(), localMatch, snap);
          toast(`Welcome, ${localMatch.fullName.split(' ')[0]}!`);
          return;
        }
      }

      const res = await apiCall('login', { username: normalizedUsername, pin: secret, includeBootstrap: true }, { noQueue: true });
      await completeSessionLogin(res.token, res.user, res.bootstrap);
    } catch (err) {
      // Offline / Demo fallback if local credentials match
      const fallbackMatch = tryLocalAuthMatch(normalizedUsername, secret);
      if (fallbackMatch && (/Unable to reach/i.test(err.message) || !S.url)) {
        const snap = buildDefaultBootstrap(fallbackMatch);
        await completeSessionLogin('LOCAL_' + Date.now(), fallbackMatch, snap);
        toast('Signed in with offline workspace snapshot.');
        return;
      }
      errEl.textContent = err.message;
      S.pin = '';
      paintPinDots();
    } finally {
      btn.disabled = false;
      btn.innerHTML = prevHtml;
    }
  }

  async function submitSignup(ev) {
    if (ev) ev.preventDefault();
    const form = $('#form-signup');
    const errEl = $('#signup-err');
    errEl.textContent = '';
    errEl.classList.remove('ok');

    const fd = Object.fromEntries(new FormData(form).entries());
    const fullName = String(fd.fullName || '').trim();
    const username = String(fd.username || '').trim().toLowerCase().replace(/\s+/g, '');
    const phone = String(fd.phone || '').trim();
    const email = String(fd.email || '').trim().toLowerCase();
    const pin = String(fd.pin || '').trim();
    const accountType = String(fd.accountType || 'MEMBER').toUpperCase();
    const fitnessGoal = String(fd.fitnessGoal || 'Strength & Hypertrophy');

    if (!fullName || fullName.length < 2) {
      errEl.textContent = 'Please enter your full name.';
      $('#su-name').focus();
      return;
    }
    if (!username || username.length < 3) {
      errEl.textContent = 'Choose a username with at least 3 characters.';
      $('#su-user').focus();
      return;
    }
    if (!phone || phone.replace(/\D/g, '').length < 8) {
      errEl.textContent = 'Please enter a valid mobile or WhatsApp number.';
      $('#su-phone').focus();
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errEl.textContent = 'Please enter a valid email address.';
      $('#su-email').focus();
      return;
    }
    if (!pin || pin.length < 4) {
      errEl.textContent = 'Security PIN or password must be at least 4 characters.';
      $('#su-pin').focus();
      return;
    }

    const existingLocal = [...getLocalUsers(), ...BUILTIN_DEMO_ACCOUNTS].some(
      (u) => u.username.toLowerCase() === username
    );
    if (existingLocal) {
      errEl.textContent = `Username "${username}" is already registered. Choose another or sign in.`;
      $('#su-user').focus();
      return;
    }

    const btn = $('#signup-submit');
    const prevHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span>Creating Workspace…</span><span class="btn-arrow-circle" aria-hidden="true">⋯</span>';

    try {
      const res = await apiCall('signup', {
        fullName,
        username,
        phone,
        email,
        pin,
        accountType,
        fitnessGoal,
        includeBootstrap: true
      }, { noQueue: true });
      await completeSessionLogin(res.token, res.user, res.bootstrap);
      toast(`Account created! Welcome to ${gymName()}, ${fullName.split(' ')[0]}.`);
    } catch (err) {
      // Seamless full-stack local registration fallback if remote Apps Script hasn't been redeployed yet
      if (/Unknown API action|Unable to reach|Configure the Apps Script/i.test(err.message)) {
        const localUsers = getLocalUsers();
        const nextNum = 1050 + localUsers.length + 1;
        const linkedMemberId = accountType === 'MEMBER' ? `GYM-${nextNum}` : '';
        const newUser = {
          userId: `USR-L${localUsers.length + 10}`,
          username,
          fullName,
          email,
          phone,
          pin,
          fitnessGoal,
          role: accountType === 'TRAINER' ? 'TRAINER' : 'MEMBER',
          linkedMemberId
        };
        localUsers.push(newUser);
        saveLocalUsers(localUsers);

        const snap = buildDefaultBootstrap(newUser);
        await completeSessionLogin('LOCAL_' + Date.now(), newUser, snap);
        toast(`Account created! Digital pass ${linkedMemberId || '@' + username} is active.`);
        return;
      }
      errEl.textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.innerHTML = prevHtml;
    }
  }

  async function submitForgot(ev) {
    if (ev) ev.preventDefault();
    const errEl = $('#forgot-err');
    errEl.textContent = '';
    errEl.classList.remove('ok');

    const identifier = $('#fg-identifier').value.trim();
    if (!identifier) {
      errEl.textContent = 'Enter your username, Member ID, email, or phone.';
      $('#fg-identifier').focus();
      return;
    }

    const btn = $('#forgot-submit');
    const btnTxt = $('#forgot-submit-txt');

    if (S.forgotStage === 1) {
      btn.disabled = true;
      btnTxt.textContent = 'Verifying Account…';
      try {
        let verifiedData = null;
        try {
          verifiedData = await apiCall('forgot_password', { stage: 'request', identifier }, { noQueue: true });
        } catch (apiErr) {
          if (/Unknown API action|Unable to reach|Configure the Apps Script/i.test(apiErr.message)) {
            const cleanId = identifier.toLowerCase();
            const pool = [...getLocalUsers(), ...BUILTIN_DEMO_ACCOUNTS];
            const hit = pool.find((u) =>
              u.username.toLowerCase() === cleanId ||
              (u.linkedMemberId && u.linkedMemberId.toLowerCase() === cleanId) ||
              (u.email && u.email.toLowerCase() === cleanId)
            );
            if (!hit) {
              throw new Error(`No active account matched "${identifier}". Try "member", "GYM-1001", or "trainer".`);
            }
            const genOtp = String(Math.floor(100000 + Math.random() * 900000));
            verifiedData = {
              recoveryToken: 'LOCAL_REC_' + Date.now(),
              username: hit.username,
              maskedAccount: `${hit.fullName}${hit.linkedMemberId ? ' (' + hit.linkedMemberId + ')' : ''}`,
              demoCode: genOtp
            };
          } else {
            throw apiErr;
          }
        }

        S.forgotStage = 2;
        S.recoveryToken = verifiedData.recoveryToken;
        S.recoveryDemoOtp = verifiedData.demoCode || '';
        S.recoveryUsername = verifiedData.username;

        $('#fg-stage-1').hidden = true;
        $('#fg-stage-2').hidden = false;
        $('#fg-step-badge').textContent = 'Step 2 of 2';
        $('#forgot-sub').textContent = 'Verify the 6-digit code and set your new security PIN or password.';
        $('#fg-account-label').textContent = `Verified: ${verifiedData.maskedAccount}`;
        $('#fg-code-hint').textContent = S.recoveryDemoOtp
          ? `Demo recovery code: ${S.recoveryDemoOtp} (tap Fill Code)`
          : 'Enter the 6-digit verification code.';
        $('#fg-otp').required = true;
        $('#fg-new-pin').required = true;
        btnTxt.textContent = 'Update Credentials';
        $('#fg-otp').focus();
      } catch (err) {
        errEl.textContent = err.message;
        btnTxt.textContent = 'Send Verification Code';
      } finally {
        btn.disabled = false;
      }
      return;
    }

    // Stage 2: Verify code & apply new PIN/password
    const code = $('#fg-otp').value.trim();
    const newPin = $('#fg-new-pin').value.trim();

    if (!/^\d{6}$/.test(code)) {
      errEl.textContent = 'Enter the 6-digit numeric verification code.';
      $('#fg-otp').focus();
      return;
    }
    if (!newPin || newPin.length < 4) {
      errEl.textContent = 'New PIN or password must be at least 4 characters.';
      $('#fg-new-pin').focus();
      return;
    }

    btn.disabled = true;
    btnTxt.textContent = 'Updating Credentials…';

    try {
      if (String(S.recoveryToken).startsWith('LOCAL_REC_')) {
        if (code !== S.recoveryDemoOtp) {
          throw new Error('Invalid 6-digit verification code.');
        }
        setPinOverride(S.recoveryUsername, newPin);
      } else {
        await apiCall('forgot_password', {
          stage: 'reset',
          identifier: S.recoveryUsername || identifier,
          recoveryToken: S.recoveryToken,
          code,
          newPin
        }, { noQueue: true });
        setPinOverride(S.recoveryUsername || identifier, newPin);
      }

      toast(`Credentials updated for @${S.recoveryUsername}. Sign in with your new PIN.`);
      switchAuthScreen('signin');
      $('#l-user').value = S.recoveryUsername;
      $('#l-pin').value = newPin;
      S.pin = newPin;
      paintPinDots();
      const loginErr = $('#login-err');
      loginErr.textContent = 'Credentials reset! Click Sign In to launch your workspace.';
      loginErr.classList.add('ok');
    } catch (err) {
      errEl.textContent = err.message;
    } finally {
      btn.disabled = false;
      if (S.forgotStage === 2) btnTxt.textContent = 'Update Credentials';
    }
  }

  function applyRBAC() {
    if (!S.user) return;
    const role = S.user.role;
    $$('[data-roles]').forEach((el) => {
      const allowed = el.dataset.roles.split(',').map((r) => r.trim());
      el.classList.toggle('hide', !allowed.includes(role));
    });
    const crumb = $('#crumb-role');
    if (crumb) crumb.textContent = role + ' PORTAL';
  }

  async function mountWorkspace(alreadyHydrated = false) {
    $('#login').classList.add('hide');
    $('#app').classList.remove('hide');

    const u = S.user;
    const cleanShortName = String(u.fullName || 'User').replace(/\s*\([^)]*\)\s*/g, '').trim().split(/\s+/).slice(0, 2).join(' ');
    const uName = $('#u-name');
    if (uName) uName.textContent = cleanShortName || u.fullName;
    const uFullEl = $('#u-full-name');
    if (uFullEl) uFullEl.textContent = u.fullName;
    const av = $('#u-av');
    if (av) av.textContent = initials(u.fullName);
    const roleBadge = $('#u-role');
    if (roleBadge) {
      roleBadge.textContent = u.role;
      roleBadge.className = 'role ' + u.role;
    }

    applyRBAC();
    syncTimerUI();
    paintShellBranding();
    rebuildMemberIndex();

    const defaultView = 'dashboard';
    navigateTo(defaultView);

    try {
      if (!alreadyHydrated) {
        await refreshBootstrap(true);
      }
      await flushOfflineQueue();
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  function logout(silent = false) {
    if (!silent && S.token && S.url && !String(S.token).startsWith('LOCAL_')) {
      apiCall('logout', {}, { noQueue: true }).catch(() => {});
    }
    stopRestTimer();
    S.token = '';
    S.user = null;
    S.scan = null;
    S.view = '';
    S.ptMember = '';
    S.labMember = '';
    S.fees = null;
    S.feesKey = '';
    S.users = [];
    S.logs = [];
    S.search = '';
    S.filter = 'ALL';
    S.pin = '';

    ['gym_token', 'gym_user', 'gym_cache', 'gym_fees_cache'].forEach((k) => {
      Storage.del(k);
      SessionStore.del(k);
    });

    D = buildDefaultBootstrap(null);
    rebuildMemberIndex();

    const userInp = $('#l-user');
    if (userInp) userInp.value = '';
    const pinInp = $('#l-pin');
    if (pinInp) pinInp.value = '';
    $$('#role-chips button').forEach((b) => b.classList.remove('on'));
    paintPinDots();

    closeModal();
    const alertsPop = $('#alerts-pop');
    if (alertsPop) alertsPop.classList.add('hide');
    const uPop = $('#user-menu-pop');
    if (uPop) uPop.classList.add('hide');
    $('#app').classList.add('hide');
    $('#login').classList.remove('hide');
    switchAuthScreen('signin');
  }

  function paintShellBranding() {
    const full = gymName();
    const firstWord = (full.split(/\s+/)[0] || 'ironpulse').toLowerCase();
    const loginBrand = $('#login-gym');
    const sideBrand = $('#side-gym');
    const footBrand = $('#foot-gym');
    if (loginBrand) loginBrand.textContent = firstWord;
    if (sideBrand) sideBrand.textContent = firstWord;
    $$('.js-brand-short').forEach((el) => { el.textContent = firstWord; });
    if (footBrand) footBrand.textContent = full;
    document.title = `${full} — Executive Gym OS`;
  }

  /* ==========================================================================
     5. UI PRIMITIVES, COMMAND PALETTE & QR / BARCODE SVG ENGINES
     ========================================================================== */

  let toastTimer = null;
  function toast(message, type = 'ok') {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'show' + (type === 'err' ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, 3200);
  }

  function openModal(title, bodyHtml, onSubmit, submitLabel = 'Save Changes') {
    const dlg = $('#modal');
    $('#modal-title').textContent = title;
    const footer = onSubmit
      ? `<div class="mfoot">
           <button type="button" class="btn soft" data-act="close">Cancel</button>
           <button type="submit" class="btn" id="modal-submit">${esc(submitLabel)}</button>
         </div>`
      : '';
    $('#modal-body').innerHTML = `<form id="mf" novalidate>${bodyHtml}${footer}</form>`;

    if (!dlg.open) dlg.showModal();

    const firstInput = $('#mf input:not([type="hidden"]):not([readonly]), #mf select, #mf textarea');
    if (firstInput) firstInput.focus({ preventScroll: true });

    $('#mf').onsubmit = async (ev) => {
      ev.preventDefault();
      if (!onSubmit) return;
      if (!ev.target.reportValidity()) return;
      const submitBtn = $('#modal-submit');
      const oldTxt = submitBtn ? submitBtn.textContent : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Processing…';
      }
      try {
        const data = Object.fromEntries(new FormData(ev.target).entries());
        await onSubmit(data);
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = oldTxt;
        }
      }
    };
  }

  function closeModal() {
    const dlg = $('#modal');
    if (dlg && dlg.open) dlg.close();
  }

  function openCommandPalette() {
    if (!S.user) return;
    const commands = [];
    const addCmd = (label, hint, run) => commands.push({ label, hint, run });

    addCmd('Go to Dashboard', 'Biometric overview & Program dock', () => navigateTo('dashboard'));
    if (hasRole('ADMIN', 'RECEPTIONIST', 'TRAINER')) {
      addCmd('Open Live Attendance & QR Desk', 'Scan QR pass or mark check-in/out', () => navigateTo('attendance'));
      addCmd('Browse Members Directory', 'Search members & issue digital QR passes', () => navigateTo('members'));
    }
    if (hasRole('ADMIN', 'RECEPTIONIST')) {
      addCmd('New Member Admission', 'Enroll athlete & auto-calculate expiry', () => openMemberModal('new'));
      addCmd('Collect Membership Fee', 'Generate 80mm thermal receipt', () => openCollectFeeModal(''));
      addCmd('Open Plans & Billing Analytics', 'Pricing tiers & fee receipt ledger', () => navigateTo('fees'));
    }
    if (hasRole('MEMBER')) {
      addCmd('Open My Digital QR Pass & Program', 'Show barcode/QR & training checklist', () => navigateTo('mypass'));
      if (D.member) addCmd('Print My QR ID Card', '86mm printable pass', () => printMemberPass(D.member));
    }
    if (hasRole('MEMBER', 'TRAINER', 'ADMIN')) {
      addCmd('Open ✦ AI Coach & Fitness Lab', 'Weight curve, 12-week heatmap, PRs & calculators', () => navigateTo('progress'));
      addCmd('Log Body Weight / Strength PR', 'Record self-service biometric metrics', () => openProgressLogModal());
      addCmd('Start 60-Second Workout Rest Timer', 'Live header countdown with audio chime', () => { startRestTimer(60); navigateTo('progress'); });
    }
    if (hasRole('ADMIN', 'TRAINER')) {
      addCmd('Open Program & PT Splits', 'Edit training microcycles & log PT sessions', () => navigateTo('pt'));
    }
    if (hasRole('ADMIN')) {
      addCmd('Team, RBAC & Audit History', 'Manage staff PINs & security logs', () => navigateTo('users'));
      addCmd('Gym Branding & DB Settings', 'Receipt profile & 9-sheet verification', () => navigateTo('settings'));
    }
    addCmd('Force Sync with Google Sheets', 'Revalidate local SWR cache now', () => refreshBootstrap(false));

    if (hasRole('ADMIN', 'RECEPTIONIST', 'TRAINER')) {
      (D.members || []).slice(0, 15).forEach((m) => {
        addCmd(`Member: ${m.FullName} (${m.MemberID})`, `${m.PlanName} · ${m.liveStatus}`, () => runMemberScan(m.MemberID));
      });
    }

    openModal(
      'Quick Search & Command Palette',
      `<input id="cmd-filter" type="search" placeholder="Search member, GYM-ID, view, or action…" autocomplete="off">
       <div class="cmd-list" id="cmd-results"></div>`
    );

    const listEl = $('#cmd-results');
    const paintCmds = (q) => {
      const clean = q.trim().toLowerCase();
      const hits = commands.filter((c) => !clean || `${c.label} ${c.hint}`.toLowerCase().includes(clean));
      listEl.innerHTML = hits.length
        ? hits.map((c, idx) => `
            <button type="button" class="cmd-item" data-cidx="${commands.indexOf(c)}">
              <div>
                <div style="font-weight:600;font-size:13px;color:var(--ink)">${esc(c.label)}</div>
                <small class="mute">${esc(c.hint)}</small>
              </div>
              <span class="mute mono" style="font-size:11px">${idx === 0 ? '↵' : '↗'}</span>
            </button>`).join('')
        : `<p class="mute" style="padding:18px;text-align:center">No matching commands or members.</p>`;

      $$('[data-cidx]', listEl).forEach((b) => {
        b.onclick = () => {
          const item = commands[Number(b.dataset.cidx)];
          closeModal();
          if (item) item.run();
        };
      });
      return hits;
    };

    let currentHits = paintCmds('');
    const inp = $('#cmd-filter');
    inp.oninput = () => { currentHits = paintCmds(inp.value); };
    inp.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && currentHits.length) {
        e.preventDefault();
        const topItem = currentHits[0];
        closeModal();
        topItem.run();
      }
    });
  }

  const initials = (name) => String(name || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || 'U';

  const pill = (status) => `<span class="st ${esc(status)}">${esc(String(status || '').replace(/_/g, ' '))}</span>`;

  const field = (name, label, value = '', type = 'text', attrs = '') =>
    `<div class="field"><label for="f-${name}">${esc(label)}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${attrs}></div>`;

  const selectField = (name, label, options, selectedVal = '') =>
    `<div class="field"><label for="f-${name}">${esc(label)}</label><select id="f-${name}" name="${name}">${options.map((opt) => {
      const [val, txt] = Array.isArray(opt) ? opt : [opt, opt];
      return `<option value="${esc(val)}" ${String(val) === String(selectedVal) ? 'selected' : ''}>${esc(txt)}</option>`;
    }).join('')}</select></div>`;

  const viewHeader = (title, subtitle, toolsHtml = '') =>
    `<div class="vh"><div><h2>${esc(title)}</h2>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</div><div class="tools">${toolsHtml}</div></div>`;

  const listRow = (chipMain, chipSub, titleHtml, metaHtml, catHtml, actionsHtml, highlight = false) =>
    `<div class="row${highlight ? ' hl' : ''}">
       <div class="chip"><b>${chipMain}</b><small>${chipSub}</small></div>
       <div class="rt"><h4>${titleHtml}</h4>${metaHtml}</div>
       <div class="cat">${catHtml}</div>
       <div class="acts">${actionsHtml}</div>
     </div>`;

  const emptyState = (msg) => `<p class="mute" style="padding:28px 12px;text-align:center">${esc(msg)}</p>`;

  const waUrl = (phone, message) => {
    let digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) digits = '91' + digits;
    return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(message);
  };

  const formatStatusSummary = (m) => m.liveStatus === 'EXPIRED'
    ? `EXPIRED • ${Math.abs(m.daysRemaining)} Days Overdue`
    : `${m.liveStatus === 'ACTIVE' ? 'ACTIVE' : 'EXPIRING SOON'} • ${m.daysRemaining} Days Left`;

  /* ---- Memoized ISO/IEC 18004 Version 2-L QR Code SVG Generator ---- */
  const qrMemo = new Map();
  function generateQRCodeSVG(text) {
    const key = String(text || '').slice(0, 32);
    if (qrMemo.has(key)) return qrMemo.get(key);

    const bytes = Array.from(new TextEncoder().encode(key));
    const N = 25;
    const DATA_LEN = 34;
    const ECC_LEN = 10;

    const bits = [];
    const pushBits = (val, count) => {
      for (let i = count - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    bytes.forEach((b) => pushBits(b, 8));
    const maxBits = DATA_LEN * 8;
    pushBits(0, Math.min(4, maxBits - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i + b];
      data.push(byte);
    }
    const pads = [0xec, 0x11];
    for (let p = 0; data.length < DATA_LEN; p++) data.push(pads[p % 2]);

    const exp = new Uint8Array(512);
    const log = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      exp[i] = x;
      log[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
    const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]]);

    let gen = [1];
    for (let i = 0; i < ECC_LEN; i++) {
      const next = new Array(gen.length + 1).fill(0);
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= gfMul(gen[j], exp[i]);
      }
      gen = next;
    }

    const ecc = new Array(ECC_LEN).fill(0);
    for (const byte of data) {
      const factor = byte ^ ecc[0];
      ecc.shift();
      ecc.push(0);
      for (let j = 0; j < ECC_LEN; j++) ecc[j] ^= gfMul(gen[j + 1], factor);
    }

    const codewords = data.concat(ecc);
    const mat = Array.from({ length: N }, () => new Array(N).fill(0));
    const used = Array.from({ length: N }, () => new Array(N).fill(false));
    const setMod = (r, c, dark) => {
      if (r >= 0 && r < N && c >= 0 && c < N) {
        mat[r][c] = dark ? 1 : 0;
        used[r][c] = true;
      }
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setMod(r0 + dr, c0 + dc, inOuter && (onBorder || inCore));
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, N - 7);
    drawFinder(N - 7, 0);

    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        setMod(18 + dr, 18 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }

    for (let i = 8; i < N - 8; i++) {
      if (!used[6][i]) setMod(6, i, i % 2 === 0);
      if (!used[i][6]) setMod(i, 6, i % 2 === 0);
    }

    setMod(N - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!used[8][i]) used[8][i] = true;
      if (!used[i][8]) used[i][8] = true;
    }
    for (let i = 0; i < 8; i++) {
      used[8][N - 1 - i] = true;
      if (i < 7) used[N - 1 - i][8] = true;
    }

    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = N - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < N; step++) {
        const r = upward ? N - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (!used[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) {
              dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            if ((r + c) % 2 === 0) dark = !dark;
            mat[r][c] = dark ? 1 : 0;
          }
        }
      }
      upward = !upward;
    }

    const fmtData = 0b01000;
    let rem = fmtData << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    }
    const fmtBits = ((fmtData << 10) | rem) ^ 0x5412;
    const fBit = (i) => ((fmtBits >> i) & 1) === 1;

    const tlCoords = [
      [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8],
      [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]
    ];
    tlCoords.forEach(([r, c], idx) => { mat[r][c] = fBit(idx) ? 1 : 0; });
    for (let i = 0; i < 8; i++) mat[8][N - 1 - i] = fBit(i) ? 1 : 0;
    for (let i = 8; i < 15; i++) mat[N - 15 + i][8] = fBit(i) ? 1 : 0;

    let path = '';
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (mat[r][c]) path += `M${c + 2},${r + 2}h1v1h-1z`;
      }
    }
    const size = N + 4;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR Code for ${esc(key)}"><rect width="${size}" height="${size}" fill="#ffffff"/><path d="${path}" fill="#111317"/></svg>`;
    qrMemo.set(key, svg);
    return svg;
  }

  const CODE39 = {
    '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
    '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
    '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', A: 'wnnnnwnnw', B: 'nnwnnwnnw',
    C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn',
    G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
    K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww',
    O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn',
    S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw',
    W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn',
    '-': 'nwnnnnwnw', '*': 'nwnnwnwnn'
  };

  function generateBarcodeSVG(code) {
    const clean = '*' + String(code || '').toUpperCase().replace(/[^0-9A-Z-]/g, '') + '*';
    let x = 8;
    let rects = '';
    for (const ch of clean) {
      const pat = CODE39[ch];
      if (!pat) continue;
      for (let i = 0; i < 9; i++) {
        const w = pat[i] === 'w' ? 3 : 1;
        if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="44"/>`;
        x += w;
      }
      x += 1;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 8} 44" preserveAspectRatio="none" fill="#111317" role="img" aria-label="Barcode ${esc(code)}">${rects}</svg>`;
  }

  /* ==========================================================================
     6. BUILT-IN WORKOUT REST TIMER (Web Audio Chime & Header Pill Sync)
     ========================================================================== */

  function formatMMSS(sec) {
    const m = Math.floor(Math.max(0, sec) / 60);
    const s = Math.max(0, sec) % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function playTimerChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [587.33, 880, 1174.66].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.14, ctx.currentTime + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.14);
        osc.stop(ctx.currentTime + i * 0.14 + 0.34);
      });
    } catch (e) {
      /* ignore audio block */
    }
  }

  function syncTimerUI() {
    const hdrPill = $('#hdr-timer-pill');
    const hdrTxt = $('#hdr-timer-txt');
    if (hdrPill && hdrTxt) {
      hdrPill.classList.toggle('hide', !S.timerRunning || !hasRole('ADMIN', 'TRAINER', 'MEMBER'));
      hdrTxt.textContent = formatMMSS(S.timerLeft);
    }
    const labReadout = $('#lab-timer-readout');
    const labRing = $('#lab-timer-ring');
    const labToggle = $('#lab-timer-toggle');
    if (labReadout) labReadout.textContent = formatMMSS(S.timerLeft);
    if (labToggle) labToggle.textContent = S.timerRunning ? '⏸ Pause' : '▶ Start Rest';
    if (labRing) {
      const circ = 2 * Math.PI * 34;
      const pct = S.timerTotal > 0 ? S.timerLeft / S.timerTotal : 0;
      labRing.setAttribute('stroke-dashoffset', String(circ * (1 - pct)));
    }
  }

  function startRestTimer(seconds) {
    if (seconds !== undefined) {
      S.timerTotal = seconds;
      S.timerLeft = seconds;
    } else if (S.timerLeft <= 0) {
      S.timerLeft = S.timerTotal;
    }
    clearInterval(S.timerId);
    S.timerRunning = true;
    syncTimerUI();
    S.timerId = setInterval(() => {
      S.timerLeft = Math.max(0, S.timerLeft - 1);
      syncTimerUI();
      if (S.timerLeft <= 0) {
        stopRestTimer(false);
        playTimerChime();
        toast('⏱ Rest complete — Ready for your next set!');
      }
    }, 1000);
  }

  function stopRestTimer(resetToTotal = true) {
    clearInterval(S.timerId);
    S.timerId = null;
    S.timerRunning = false;
    if (resetToTotal) S.timerLeft = S.timerTotal;
    syncTimerUI();
  }

  /* ==========================================================================
     7. NAVIGATION CONTROLLER
     ========================================================================== */

  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    attendance: 'QR Floor Desk',
    members: 'Members & Passes',
    fees: 'Analytics & Billing',
    pt: 'Program & PT',
    mypass: 'Program & QR Pass',
    progress: 'AI Coach & Fitness Lab',
    users: 'History & RBAC',
    settings: 'Gym Settings'
  };

  const VIEW_ROLES = {
    dashboard: ['ADMIN', 'RECEPTIONIST', 'TRAINER', 'MEMBER'],
    attendance: ['ADMIN', 'RECEPTIONIST', 'TRAINER'],
    members: ['ADMIN', 'RECEPTIONIST', 'TRAINER'],
    fees: ['ADMIN', 'RECEPTIONIST'],
    pt: ['ADMIN', 'TRAINER'],
    mypass: ['MEMBER'],
    progress: ['ADMIN', 'TRAINER', 'MEMBER'],
    users: ['ADMIN'],
    settings: ['ADMIN']
  };

  function navigateTo(view) {
    if (!S.user) return;
    const roleAllowed = VIEW_ROLES[view] && VIEW_ROLES[view].includes(S.user.role);
    const allowedBtns = $$(`.nav[data-view="${view}"]`).filter((b) => !b.classList.contains('hide'));
    if (!roleAllowed || !allowedBtns.length) {
      view = 'dashboard';
    }
    S.view = view;

    $$('.nav[data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === view);
    });
    $$('.m-nav[data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === view);
    });
    $$('.view').forEach((sec) => sec.classList.toggle('show', sec.id === 'v-' + view));

    const titleEl = $('#page-title');
    if (titleEl) titleEl.textContent = VIEW_TITLES[view] || 'Dashboard';

    const scroller = $('#workspace-scroll');
    if (scroller) scroller.scrollTop = 0;

    closeMobileDrawer();
    renderCurrentView(view);
  }

  function renderCurrentView(view) {
    const renderers = {
      dashboard: renderDashboard,
      attendance: renderAttendance,
      members: renderMembers,
      fees: renderFees,
      pt: renderPT,
      mypass: renderMemberPortal,
      progress: renderProgressLab,
      users: renderUsersAndAudit,
      settings: renderSettings
    };
    if (renderers[view]) renderers[view]();
  }

  /* ==========================================================================
     8. VIEW 1: SERENE BIOMETRIC & EXECUTIVE DASHBOARD (EXACT REFERENCE UI)
     ========================================================================== */

  function buildWeekStripHTML() {
    const base = new Date();
    base.setDate(base.getDate() + S.weekOffset * 7);
    const dowMon = (base.getDay() + 6) % 7; // 0 = Mon .. 6 = Sun
    const monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() - dowMon, 12, 0, 0);

    const prevMonthDate = new Date(monday.getFullYear(), monday.getMonth() - 1, 1);
    const nextMonthDate = new Date(monday.getFullYear(), monday.getMonth() + 1, 1);
    const prevLabel = prevMonthDate.toLocaleDateString('en-US', { month: 'short' });
    const nextLabel = nextMonthDate.toLocaleDateString('en-US', { month: 'short' });

    // Build set of dates with events (check-ins or expiries)
    const eventCounts = new Map();
    const bump = (d) => { if (d) eventCounts.set(d, (eventCounts.get(d) || 0) + 1); };
    if (S.user && S.user.role === 'MEMBER') {
      (D.attendanceHistory || []).forEach((a) => bump(a.Date));
      (D.memberLogs || []).forEach((l) => bump(l.Date));
    } else {
      (D.weekly || []).forEach((w) => { if (Number(w.count) > 0) bump(w.date); });
      (D.members || []).forEach((m) => bump(m.ExpiryDate));
    }

    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const dayBtns = [];
    for (let i = 0; i < 7; i++) {
      const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i, 12, 0, 0);
      const iso = dt.getFullYear() + '-' +
        String(dt.getMonth() + 1).padStart(2, '0') + '-' +
        String(dt.getDate()).padStart(2, '0');
      const isSelected = iso === S.selectedDate;
      const cnt = eventCounts.get(iso) || (i < 3 ? i + 1 : 0);
      let dotsHtml = '';
      if (cnt > 0) {
        const dots = Math.min(3, cnt);
        dotsHtml = `<span class="wk-dots" aria-hidden="true">${Array.from({ length: dots }, (_, k) => `<i class="${k > 0 ? 'soft' : ''}"></i>`).join('')}</span>`;
      }
      dayBtns.push(`
        <button type="button" class="wk-day ${isSelected ? 'is-active' : ''}" data-wk-date="${iso}" aria-pressed="${isSelected}">
          <span class="wk-num-wrap">
            <span class="wk-num">${dt.getDate()}</span>
            ${dotsHtml}
          </span>
          <span class="wk-lbl">${dayNames[i]}</span>
        </button>`);
    }

    return `
      <div class="sd-week-strip" role="region" aria-label="Weekly schedule">
        <div class="wk-edge">
          <span>${esc(prevLabel)}</span>
          <button type="button" class="wk-arrow" id="wk-prev" aria-label="Previous week">&lsaquo;</button>
        </div>
        <div class="wk-days">${dayBtns.join('')}</div>
        <div class="wk-edge">
          <button type="button" class="wk-arrow" id="wk-next" aria-label="Next week">&rsaquo;</button>
          <span>${esc(nextLabel)}</span>
        </div>
      </div>`;
  }

  function buildSplineSparkSVG() {
    return `
      <svg width="96" height="36" viewBox="0 0 96 36" fill="none" aria-hidden="true">
        <path d="M3 28 C12 28, 16 12, 24 12 C32 12, 37 29, 46 29 C55 29, 63 8, 72 8 C80 8, 84 23, 93 17" stroke="#111317" stroke-width="1.65" stroke-linecap="round"/>
        <circle cx="46" cy="29" r="3" fill="#ffffff" stroke="#111317" stroke-width="1.5"/>
        <circle cx="72" cy="8" r="2.7" fill="#111317"/>
      </svg>`;
  }

  function buildDotMatrixHTML(pct) {
    const total = 21; // 3 rows x 7 cols
    const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
    const filled = safePct <= 0 ? 0 : Math.max(1, Math.min(total, Math.round((safePct / 100) * total)));
    let cells = '';
    for (let i = 0; i < total; i++) {
      const cls = i < filled - 3 ? 'dark' : i < filled ? 'mid' : '';
      cells += `<i class="${cls}"></i>`;
    }
    return `<div class="bento-dot-matrix" aria-hidden="true">${cells}</div>`;
  }

  function buildEqualizerBarsHTML() {
    const heights = [6, 8, 6, 10, 7, 15, 22, 28, 18, 24, 13, 9, 11, 7, 5];
    return `<div class="bento-eq-bars" aria-hidden="true">${heights.map((h) => `<i class="${h >= 18 ? 'peak' : ''}" style="height:${h}px"></i>`).join('')}</div>`;
  }

  function buildFiveRingsHTML(activeIdx = 4) {
    const clampedIdx = Math.max(-1, Math.min(4, Number.isFinite(Number(activeIdx)) ? Math.round(Number(activeIdx)) : 4));
    return `<div class="bento-five-rings" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<i class="${i === clampedIdx ? 'active' : i < clampedIdx ? 'done' : ''}"></i>`).join('')}</div>`;
  }

  function buildPulseWaveSVG() {
    return `
      <svg width="96" height="32" viewBox="0 0 96 32" fill="none" aria-hidden="true">
        <line x1="2" y1="26" x2="94" y2="26" stroke="#e4e7ee" stroke-width="1"/>
        <path d="M3 24 L11 24 C13 24, 14 17, 17 17 C20 17, 21 24, 24 24 L31 24 C34 24, 35 11, 39 11 C43 11, 44 24, 47 24 L54 24 C56 24, 58 15, 61 15 C64 15, 65 24, 68 24 L75 24 C77 24, 79 18, 82 18 C85 18, 86 24, 89 24 L94 24" stroke="#111317" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }

  function buildCopperDropCurveSVG() {
    return `
      <svg width="100%" height="36" viewBox="0 0 180 36" preserveAspectRatio="none" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="copperArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="rgba(255,220,204,0.34)"/>
            <stop offset="100%" stop-color="rgba(255,220,204,0)"/>
          </linearGradient>
        </defs>
        <path d="M4 7 C42 7, 56 12, 86 15 C116 18, 134 28, 176 28 L176 35 L4 35 Z" fill="url(#copperArea)"/>
        <path d="M4 7 C42 7, 56 12, 86 15 C116 18, 134 28, 176 28" stroke="rgba(255,235,225,0.88)" stroke-width="1.6" stroke-linecap="round"/>
        <circle cx="4" cy="7" r="2.5" fill="#ffffff"/>
        <circle cx="176" cy="28" r="2.5" fill="#ffb899"/>
      </svg>`;
  }

  function buildOliveRulerHTML(pinIndex = 20) {
    const total = 26;
    let ticks = '';
    for (let i = 0; i < total; i++) {
      const cls = i === pinIndex ? 'pin' : i % 4 === 0 ? 'mid' : '';
      ticks += `<i class="${cls}"></i>`;
    }
    return `<div class="pg-ruler" aria-hidden="true">${ticks}</div>`;
  }

  function buildPracticeRhythmGaugeSVG(ratio = 0.72) {
    const clamped = Math.max(0.12, Math.min(0.95, ratio));
    const cx = 83;
    const cy = 78;
    const r = 58;
    // Arc from 200 deg to 340+20 = 360/0.. -> 215 deg sweep (-205° to +25° in standard SVG angles: 155° to 385°)
    const startDeg = 155;
    const sweepDeg = 230;
    const endDeg = startDeg + sweepDeg;
    const activeDeg = startDeg + sweepDeg * clamped;

    const toXY = (deg) => {
      const rad = (deg * Math.PI) / 180;
      return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
    };

    const arcPath = (fromD, toD) => {
      const [x1, y1] = toXY(fromD);
      const [x2, y2] = toXY(toD);
      const large = toD - fromD > 180 ? 1 : 0;
      return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    };

    const [dotX, dotY] = toXY(activeDeg);
    const needleR = r - 12;
    const needleRad = (activeDeg * Math.PI) / 180;
    const nx = (cx + needleR * Math.cos(needleRad)).toFixed(1);
    const ny = (cy + needleR * Math.sin(needleRad)).toFixed(1);

    return `
      <svg class="pg-gauge-svg" viewBox="0 0 166 118" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id="gaugeGlow" cx="50%" cy="62%" r="52%">
            <stop offset="0%" stop-color="rgba(255,255,255,0.14)"/>
            <stop offset="100%" stop-color="rgba(255,255,255,0)"/>
          </radialGradient>
        </defs>
        <circle cx="${cx}" cy="${cy}" r="54" fill="url(#gaugeGlow)"/>
        <path d="${arcPath(startDeg, endDeg)}" stroke="rgba(255,255,255,0.16)" stroke-width="1.8" stroke-linecap="round"/>
        <path d="${arcPath(startDeg, activeDeg)}" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="rgba(255,255,255,0.85)" stroke-width="1.5" stroke-linecap="round"/>
        <circle cx="${cx}" cy="${cy}" r="3" fill="#ffffff"/>
        <circle cx="${dotX.toFixed(1)}" cy="${dotY.toFixed(1)}" r="3.6" fill="#ffffff"/>
      </svg>`;
  }

  /* ==========================================================================
     ROLE-SPECIFIC DASHBOARD MODELS (each role only sees what it may use)
     ========================================================================== */

  const pctOf = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function daysAgoISO(n) {
    return addDays(todayStr(), -n);
  }

  function buildDashboardModel(greeting, firstName, crowd) {
    const role = S.user.role;
    const nm = esc(firstName);
    const att = D.attendance || [];
    const inside = att.filter((a) => !a.CheckOutTime);
    const members = D.members || [];
    const k = D.kpis || {};
    const expiring = D.expiring || [];
    const expired = D.expired || [];
    const urgent = expiring.length + expired.length;
    const timed = att.filter((a) => Number(a.DurationMins) > 0);
    const avgDur = timed.length ? Math.round(timed.reduce((s, a) => s + Number(a.DurationMins), 0) / timed.length) : 0;
    const weekly = D.weekly || [];
    const weeklySum = weekly.reduce((s, x) => s + Number(x.count || 0), 0);
    const dailyAvg = weekly.length ? weeklySum / weekly.length : att.length;
    const activeMembers = Number(k.active != null ? k.active : members.filter((m) => m.liveStatus === 'ACTIVE').length);
    const totalMembers = Number(k.totalMembers != null ? k.totalMembers : members.length);
    const dueList = members.filter((m) => Number(m.BalanceDue || 0) > 0);
    const dueSum = k.totalDue != null ? Number(k.totalDue) : dueList.reduce((s, m) => s + Number(m.BalanceDue || 0), 0);
    const revenue = Number(k.monthRevenue || 0);
    const collectionRate = pctOf(revenue, revenue + dueSum);
    const staffRhythm = {
      rhythmVal: dailyAvg.toFixed(1),
      rhythmRatio: clamp(dailyAvg / 15, 0.1, 0.92),
      rhythmLabel: 'Daily Check-ins',
      rhythmUnit: '/ Day'
    };

    if (role === 'MEMBER') {
      const m = D.member;
      if (!m) {
        return {
          roleTag: 'Athlete Portal',
          subtitle: `${greeting}, ${nm}. No member profile is linked to this login yet — please contact the front desk.`,
          floatLabel: 'Session Passed', floatPct: 0, aiCopy: 'Ask the front desk to link your Member ID to unlock your pass, program and AI Coach.', aiTargetView: 'mypass',
          c2Title: 'Readiness Score', c2Sub: 'Awaiting profile', c2Val: 0, c2Unit: '/ 100', c2Go: 'mypass',
          c3Title: 'Floor Flow', c3Sub: `${crowd.label} · ${crowd.inside} on floor`, c3Val: crowd.pct, c3Unit: '%', c3Go: 'mypass',
          c4Title: 'Hydration', c4Sub: 'Goal 3.5 L', c4Val: '0.0', c4Unit: 'L', c4Go: 'progress',
          c5Title: 'Recovery Today', c5Sub: 'Log a check-in', c5Val: 0, c5Unit: '%', c5Go: 'progress', c5RingIdx: -1,
          c6Title: 'Weekly Sessions', c6Sub: 'Last 7 days', c6Val: 0, c6Unit: 'visits', c6Go: 'mypass',
          dockSub: 'Your plan will appear here once your profile is linked',
          dockActionsHtml: '<button type="button" class="dock-pill-btn light" data-go="mypass">My Pass ↗</button>',
          pills: [['Plan', '—'], ['Days left', '—'], ['Balance due', '—']],
          g1: { title: 'Morning Reset', sub: 'Mobility & core', val: 0, barPct: 0, metaTop: 'Remaining', metaBot: '—', footL: 'Completed', footR: '—', go: 'mypass' },
          g2: { title: 'Strength Focus', sub: 'Monthly goal', val: 0, pinIdx: 0, metaTop: 'Target', metaBot: '—', footL: 'This month', footR: '—', go: 'progress' },
          g3: { title: 'Body Weight', sub: 'Trend', val: '0.0', unit: 'kg', metaTop: 'Goal', metaBot: '—', footL: 'Latest', footR: '—', go: 'progress' },
          rhythmVal: '0.0', rhythmRatio: 0.1, rhythmLabel: 'Practice Rhythm', rhythmUnit: '/ Week'
        };
      }
      const mid = m.MemberID;
      const wp = (D.workouts || [])[0] || {};
      const splitItems = wp.WorkoutSplit ? wp.WorkoutSplit.split('|').filter(Boolean) : [];
      const blocks = Math.max(1, splitItems.length || 4);
      const chkDone = Storage.get(`gym_chk_${mid}_${todayStr()}`, []).length;
      const sessionPct = clamp(pctOf(chkDone, blocks), 0, 100);
      const hist = D.attendanceHistory || [];
      const week = new Set(hist.filter((a) => String(a.Date) >= daysAgoISO(6)).map((a) => a.Date)).size;
      const month28 = new Set(hist.filter((a) => String(a.Date) >= daysAgoISO(27)).map((a) => a.Date)).size;
      const monthPrefix = todayStr().slice(0, 7);
      const monthVisits = new Set(hist.filter((a) => String(a.Date || '').startsWith(monthPrefix)).map((a) => a.Date)).size;
      const monthlyGoal = Math.max(4, Number(Storage.get(`gym_goal_${mid}`, 16)));
      const logs = getLogsForMember(mid);
      const latest = logs[logs.length - 1];
      const weights = logs.filter((l) => Number(l.WeightKg) > 0);
      const wFirst = weights.length ? Number(weights[0].WeightKg) : 0;
      const wLast = weights.length ? Number(weights[weights.length - 1].WeightKg) : 0;
      const water = Number(Storage.get(`gym_hydro_${mid}_${todayStr()}`, latest && latest.Date === todayStr() && latest.WaterLiters ? Number(latest.WaterLiters) : 0));
      const energy = latest && Number(latest.EnergyScore) ? Number(latest.EnergyScore) : 0;
      const readiness = clamp(Math.round(52 + (energy || 3) * 7 + Math.min(week, 5) * 2), 40, 99);
      const bal = Number(m.BalanceDue || 0);
      const dl = Number(m.daysRemaining || 0);
      const goalCompletionPct = clamp(pctOf(monthVisits, monthlyGoal), 0, 100);

      let aiCopy = `Keep the streak alive — ${monthVisits} of ${monthlyGoal} sessions done this month. Today's program has ${blocks} blocks.`;
      let aiTargetView = 'mypass';
      if (bal > 0) {
        aiCopy = `You have ${cur(bal)} pending on your plan. Settle it at the front desk to keep your pass active.`;
      } else if (dl <= 7) {
        aiCopy = dl < 0
          ? `Your plan expired ${Math.abs(dl)} day(s) ago. Renew at the front desk to restore gym access.`
          : `Your plan expires in ${dl} day(s). Renew soon to keep your streak going.`;
      }
      const rate = month28 / 4;
      return {
        roleTag: 'Athlete Portal',
        subtitle: dl < 0
          ? `${greeting}, ${nm}. Your ${esc(m.PlanName)} plan expired ${Math.abs(dl)} day(s) ago.`
          : `${greeting}, ${nm}. ${dl} days left on your ${esc(m.PlanName)} plan.`,
        floatLabel: 'Session Passed', floatPct: sessionPct, aiCopy, aiTargetView,
        c2Title: 'Readiness Score', c2Sub: energy ? 'From latest check-in & weekly load' : 'Log a check-in to personalize', c2Val: readiness, c2Unit: '/ 100', c2Go: 'progress',
        c3Title: 'Floor Flow', c3Sub: `${crowd.label} · ${crowd.inside} on floor`, c3Val: crowd.pct, c3Unit: '%', c3Go: 'mypass',
        c4Title: 'Hydration', c4Sub: `Goal 3.5 L · ${clamp(pctOf(water, 3.5), 0, 100)}%`, c4Val: water.toFixed(1), c4Unit: 'L', c4Go: 'progress',
        c5Title: 'Recovery Today', c5Sub: energy ? 'Latest energy check-in' : 'No check-in logged yet', c5Val: energy ? energy * 20 : 0, c5Unit: '%', c5Go: 'progress', c5RingIdx: energy ? clamp(energy - 1, 0, 4) : -1,
        c6Title: 'Weekly Sessions', c6Sub: 'Verified visits · last 7 days', c6Val: week, c6Unit: 'visits', c6Go: 'mypass',
        dockSub: `Your ${m.FitnessGoal ? m.FitnessGoal.toLowerCase() : 'performance'} plan · ${m.AssignedTrainer || 'floor team'}`,
        dockActionsHtml: `
        <button type="button" class="dock-pill-btn light" data-go="mypass">Digital QR Pass ↗</button>
        <button type="button" class="dock-pill-btn" data-act="logprogress">+ Log Body &amp; PR</button>`,
        pills: [['Plan', m.PlanName], ['Days left', String(Math.max(0, dl))], ['Balance due', cur(bal)]],
        g1: { title: "Today's Program", sub: `${blocks} training blocks`, val: sessionPct, barPct: sessionPct, metaTop: 'Remaining', metaBot: `${Math.max(0, blocks - chkDone)} blocks`, footL: 'Completed', footR: `${chkDone} / ${blocks} blocks`, go: 'mypass' },
        g2: { title: 'Strength Focus', sub: 'Monthly consistency goal', val: goalCompletionPct, pinIdx: Math.round((goalCompletionPct / 100) * 25), metaTop: 'Target', metaBot: `${monthlyGoal} sessions`, footL: 'This month', footR: `${monthVisits} visits`, go: 'progress' },
        g3: { title: 'Body Weight', sub: 'Change since first log', val: weights.length > 1 ? (wLast - wFirst).toFixed(1) : '0.0', unit: 'kg', metaTop: 'Goal', metaBot: wp.TargetWeight ? `${wp.TargetWeight} kg` : 'Not set', footL: 'Latest', footR: wLast ? `${wLast} kg` : '—', go: 'progress' },
        rhythmVal: rate.toFixed(1), rhythmRatio: clamp(rate / 6, 0.1, 0.92), rhythmLabel: 'Practice Rhythm', rhythmUnit: '/ Week'
      };
    }

    if (role === 'TRAINER') {
      const activeRoster = members.filter((m) => m.liveStatus === 'ACTIVE').length;
      const myPt = (D.pt || []).length;
      const rosterIds = new Set(members.map((m) => m.MemberID));
      const rosterInside = inside.filter((a) => rosterIds.has(a.MemberID)).length;
      const logsCount = (D.memberLogs || []).length;
      const rosterHealthPct = pctOf(activeRoster, members.length);
      const rosterFloorPct = pctOf(rosterInside, members.length);
      return {
        roleTag: 'Coach Console',
        subtitle: `${greeting}, ${nm}. You coach ${members.length} assigned athlete(s) · ${rosterInside} on the floor now.`,
        floatLabel: 'Roster Flow', floatPct: rosterFloorPct,
        aiCopy: urgent
          ? `${urgent} athlete(s) on your roster are expiring or overdue — nudge them before their next session.`
          : `Your assigned roster is in good standing. ${myPt} PT session(s) are on record.`,
        aiTargetView: urgent ? 'members' : 'pt',
        c2Title: 'Roster Health', c2Sub: `${activeRoster} of ${members.length} athletes active`, c2Val: rosterHealthPct, c2Unit: '%', c2Go: 'members',
        c3Title: 'Roster On Floor', c3Sub: `${rosterInside} of ${members.length} training live`, c3Val: rosterFloorPct, c3Unit: '%', c3Go: 'attendance',
        c4Title: 'PT Sessions', c4Sub: 'Coaching sessions on record', c4Val: myPt, c4Unit: 'logged', c4Go: 'pt',
        c5Title: 'Roster Renewals', c5Sub: `${expired.length} expired · ${expiring.length} expiring`, c5Val: urgent, c5Unit: 'athletes', c5Go: 'members', c5RingIdx: urgent === 0 ? 4 : clamp(4 - urgent, 0, 3),
        c6Title: 'Athlete Lab', c6Sub: 'Weight & PR check-ins', c6Val: logsCount, c6Unit: 'logs', c6Go: 'progress',
        dockSub: `Coaching cycle · ${members.length} assigned athlete(s)`,
        dockActionsHtml: `<button type="button" class="dock-pill-btn light" data-go="pt">Coach Program ↗</button>
           <button type="button" class="dock-pill-btn" data-go="progress">AI Athlete Lab</button>
           <button type="button" class="dock-pill-btn" data-go="attendance">QR Floor</button>`,
        pills: [['Assigned athletes', String(members.length)], ['PT sessions', String(myPt)], ['Renewals due', String(urgent)]],
        g1: { title: 'Roster On Floor', sub: 'Your athletes · live', val: rosterFloorPct, barPct: rosterFloorPct, metaTop: 'On floor', metaBot: `${rosterInside} of yours`, footL: 'Check-ins today', footR: String(att.length), go: 'attendance' },
        g2: { title: 'Coaching Focus', sub: 'Plans & PT splits', val: rosterHealthPct, pinIdx: Math.round((rosterHealthPct / 100) * 25), metaTop: 'Active', metaBot: `${activeRoster} / ${members.length}`, footL: 'Workout plans', footR: `${(D.workouts || []).length} assigned`, go: 'pt' },
        g3: { title: 'Renewal Watch', sub: 'Roster expiring ≤ 7 days', val: urgent, unit: 'due', metaTop: 'Expired', metaBot: String(expired.length), footL: 'Expiring soon', footR: String(expiring.length), go: 'members' },
        ...staffRhythm
      };
    }

    // ADMIN & RECEPTIONIST share club data but get distinct operational priorities & actions
    const isAdmin = role === 'ADMIN';
    const retentionPct = pctOf(activeMembers, totalMembers);
    const base = {
      floatLabel: 'Floor Load', floatPct: crowd.pct,
      c3Title: 'Floor Flow', c3Sub: `${crowd.label} · ${inside.length} inside`, c3Val: crowd.pct, c3Unit: '%', c3Go: 'attendance',
      g1: { title: 'Gate Traffic', sub: 'QR gate & check-ins · live', val: crowd.pct, barPct: crowd.pct, metaTop: 'On floor', metaBot: `${inside.length} athletes`, footL: 'Verified today', footR: `${att.length} check-ins`, go: 'attendance' },
      ...staffRhythm
    };

    if (isAdmin) {
      return {
        ...base,
        roleTag: 'Executive Admin',
        subtitle: `${greeting}, ${nm}. ${inside.length} on the floor · ${cur(revenue)} collected this month.`,
        aiCopy: urgent || dueList.length
          ? `${urgent} membership(s) need renewal follow-up and ${dueList.length} account(s) carry dues of ${cur(dueSum)}.`
          : `All memberships are in good standing. ${inside.length} athletes are training right now.`,
        aiTargetView: urgent || dueList.length ? 'fees' : 'attendance',
        c2Title: 'Retention Score', c2Sub: `${activeMembers} of ${totalMembers} members active`, c2Val: retentionPct, c2Unit: '%', c2Go: 'members',
        c4Title: 'Session Pace', c4Sub: 'Average completed session', c4Val: avgDur, c4Unit: 'min', c4Go: 'attendance',
        c5Title: 'Fee Recovery', c5Sub: `Collected ${cur(revenue)} this month`, c5Val: collectionRate, c5Unit: '%', c5Go: 'fees', c5RingIdx: clamp(Math.round((collectionRate / 100) * 4), 0, 4),
        c6Title: 'Check-In Pulse', c6Sub: 'Verified gate entries today', c6Val: att.length, c6Unit: 'visits', c6Go: 'attendance',
        dockSub: `${gymName()} · executive club operations`,
        dockActionsHtml: `<button type="button" class="dock-pill-btn light" data-act="admit">+ New Admission</button>
           <button type="button" class="dock-pill-btn" data-go="attendance">QR Desk</button>
           <button type="button" class="dock-pill-btn" data-act="collect">Collect Fee</button>
           <button type="button" class="dock-pill-btn" data-go="users">Team &amp; RBAC</button>`,
        pills: [['Avg session', `${avgDur} min`], ['Pending dues', cur(dueSum)], ['Renewals due', String(urgent)]],
        g2: { title: 'Roster Health', sub: 'Members & coaching', val: retentionPct, pinIdx: Math.round((retentionPct / 100) * 25), metaTop: 'Active', metaBot: `${activeMembers} / ${totalMembers}`, footL: 'PT sessions logged', footR: String((D.pt || []).length), go: 'pt' },
        g3: { title: 'Renewal Radar', sub: 'Expiring ≤ 7 days & overdue', val: urgent, unit: 'due', metaTop: 'Expired', metaBot: String(expired.length), footL: 'Expiring soon', footR: String(expiring.length), go: 'members' }
      };
    }

    // RECEPTIONIST — front-desk operations only (no PT, AI Lab, Users, or Settings)
    const cleanStandingPct = clamp(100 - pctOf(urgent, Math.max(1, totalMembers)), 0, 100);
    return {
      ...base,
      roleTag: 'Front Desk',
      subtitle: `${greeting}, ${nm}. ${inside.length} on the floor · ${urgent} renewal(s) and ${dueList.length} due account(s) at the desk.`,
      aiCopy: urgent || dueList.length
        ? `${urgent} renewal follow-up(s) and ${cur(dueSum)} in pending dues are waiting at the front desk.`
        : `The desk is clear. ${att.length} check-in(s) verified today.`,
      aiTargetView: urgent ? 'members' : dueList.length ? 'fees' : 'attendance',
      c2Title: 'Active Members', c2Sub: `of ${totalMembers} total members`, c2Val: activeMembers, c2Unit: '', c2Go: 'members',
      c4Title: "Today's Check-ins", c4Sub: `${inside.length} still inside`, c4Val: att.length, c4Unit: 'visits', c4Go: 'attendance',
      c5Title: 'Pending Dues', c5Sub: `${cur(dueSum)} outstanding`, c5Val: dueList.length, c5Unit: 'accounts', c5Go: 'fees', c5RingIdx: dueList.length === 0 ? 4 : clamp(4 - dueList.length, 0, 3),
      c6Title: 'Renewals Due', c6Sub: `${expired.length} expired · ${expiring.length} expiring`, c6Val: urgent, c6Unit: 'members', c6Go: 'members',
      dockSub: `${gymName()} · front-desk operations`,
      dockActionsHtml: `<button type="button" class="dock-pill-btn light" data-act="admit">+ New Admission</button>
           <button type="button" class="dock-pill-btn" data-go="attendance">QR Desk</button>
           <button type="button" class="dock-pill-btn" data-act="collect">Collect Fee</button>`,
      pills: [['Collected this month', cur(revenue)], ['Pending dues', cur(dueSum)], ['Avg session', `${avgDur} min`]],
      g2: { title: 'Renewal Radar', sub: 'Expiring ≤ 7 days & overdue', val: urgent, unit: 'due', pinIdx: Math.round((cleanStandingPct / 100) * 25), metaTop: 'Expired', metaBot: String(expired.length), footL: 'Expiring soon', footR: String(expiring.length), go: 'members' },
      g3: { title: 'Dues Collection', sub: 'This month', val: collectionRate, metaTop: 'Outstanding', metaBot: cur(dueSum), footL: 'Collected', footR: cur(revenue), go: 'fees' }
    };
  }

  function renderDashboard() {
    const el = $('#v-dashboard');
    if (!S.user || !el) return;

    const hr = new Date().getHours();
    const greeting = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const firstName = String(S.user.fullName || 'Alex').replace(/\s*\([^)]*\)\s*/g, '').trim().split(/\s+/)[0] || 'Alex';
    const crowd = getCrowdStatus();

    const M = buildDashboardModel(greeting, firstName, crowd);
    const { roleTag, subtitle, floatLabel, floatPct, aiCopy, aiTargetView,
      c2Title, c2Sub, c2Val, c2Unit, c2Go,
      c3Title, c3Sub, c3Val, c3Unit, c3Go,
      c4Title, c4Sub, c4Val, c4Unit, c4Go,
      c5Title, c5Sub, c5Val, c5Unit, c5Go, c5RingIdx,
      c6Title, c6Sub, c6Val, c6Unit, c6Go,
      dockSub, dockActionsHtml, pills, g1, g2, g3,
      rhythmVal, rhythmRatio, rhythmLabel, rhythmUnit } = M;

    // Build 24 dots for floating frosted card
    const floatDotsOn = Math.round((floatPct / 100) * 24);
    const floatDotsHtml = Array.from({ length: 24 }, (_, idx) => {
      const cls = idx < floatDotsOn - 2 ? 'on' : idx < floatDotsOn ? 'mid' : '';
      return `<i class="${cls}"></i>`;
    }).join('');

    el.innerHTML = `
      <div class="serene-dash">

        <!-- ROW 1: EDITORIAL TITLE + HORIZONTAL 7-DAY WEEK STRIP -->
        <div class="sd-head-row">
          <div class="sd-title-block">
            <span class="sd-role-tag">${esc(roleTag || S.user.role)}</span>
            <h1>Dashboard</h1>
            <p>${subtitle}</p>
          </div>
          ${buildWeekStripHTML()}
        </div>

        <!-- ROW 2: MONOCHROME BIOMETRIC ATHLETE STAGE + 3x2 BENTO CARDS -->
        <div class="sd-upper-grid">

          <!-- Left Monochrome Studio Athlete with Concentric Rings & Frosted Pass Card -->
          <div class="sd-athlete-stage">
            <svg class="sd-ethereal-waves" viewBox="0 0 500 400" preserveAspectRatio="none" fill="none" aria-hidden="true">
              <path d="M-20 150 C80 110, 160 190, 270 155 C360 125, 430 165, 520 130" stroke="rgba(255,255,255,0.9)" stroke-width="26" stroke-linecap="round" filter="blur(8px)"/>
              <path d="M-20 205 C95 165, 180 235, 295 198 C385 170, 440 205, 520 185" stroke="rgba(255,255,255,0.75)" stroke-width="18" stroke-linecap="round" filter="blur(6px)"/>
              <path d="M-10 250 C90 225, 190 270, 310 235" stroke="rgba(255,255,255,0.65)" stroke-width="12" stroke-linecap="round" filter="blur(5px)"/>
            </svg>

            <img
              src="assets/hero-athlete.jpg"
              alt="Monochrome athlete recovery and biometric posture"
              class="sd-athlete-img"
              width="800"
              height="600"
            >

            <div class="sd-chakra-rings" aria-hidden="true">
              <span class="sd-ring r1"><i></i></span>
              <span class="sd-ring r2"><i></i></span>
              <span class="sd-ring r3"><i></i></span>
            </div>
            <span class="sd-connector-line" aria-hidden="true"></span>

            <div class="sd-float-card" data-go="${esc(aiTargetView)}" role="button" tabindex="0" aria-label="${esc(floatLabel)} ${floatPct}%">
              <div class="sfc-top">
                <span class="sfc-lbl">${esc(floatLabel)}</span>
                <span class="sfc-val">${floatPct}<small>%</small></span>
              </div>
              <div class="sfc-dots" aria-hidden="true">${floatDotsHtml}</div>
            </div>
          </div>

          <!-- Right 3x2 Bento Cards Grid -->
          <div class="sd-bento-grid">

            <!-- Card 1: Featured Frosted Mesh AI Insight -->
            <article class="s-card ai-mesh">
              <div class="sc-top">
                <span class="sc-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 3l1.8 4.4L18.2 9l-4.4 1.8L12 15.2l-1.8-4.4L5.8 9l4.4-1.6L12 3z"/><circle cx="18.5" cy="17.5" r="1.5"/></svg>
                </span>
                <button type="button" class="sc-arrow" data-go="${esc(aiTargetView)}" aria-label="Open AI Insight action">↗</button>
              </div>
              <div class="sc-mid">
                <h3>AI Insight</h3>
                <small>Updated 2 min ago</small>
              </div>
              <p class="sc-ai-copy">${esc(aiCopy)}</p>
            </article>

            <!-- Card 2: Spline Curve Metric -->
            <article class="s-card">
              <div class="sc-top">
                <span class="sc-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
                </span>
                <button type="button" class="sc-arrow" data-go="${esc(c2Go)}" aria-label="Open ${esc(c2Title)}">↗</button>
              </div>
              <div class="sc-mid">
                <h3>${esc(c2Title)}</h3>
                <small>${esc(c2Sub)}</small>
              </div>
              <div class="sc-bot">
                <div class="sc-metric">${c2Val}<small>${esc(c2Unit)}</small></div>
                <div class="sc-viz">${buildSplineSparkSVG()}</div>
              </div>
            </article>

            <!-- Card 3: Dot-Matrix Flow -->
            <article class="s-card">
              <div class="sc-top">
                <span class="sc-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/></svg>
                </span>
                <button type="button" class="sc-arrow" data-go="${esc(c3Go)}" aria-label="Open ${esc(c3Title)}">↗</button>
              </div>
              <div class="sc-mid">
                <h3>${esc(c3Title)}</h3>
                <small>${esc(c3Sub)}</small>
              </div>
              <div class="sc-bot">
                <div class="sc-metric">${c3Val}<small>${esc(c3Unit)}</small></div>
                <div class="sc-viz">${buildDotMatrixHTML(c3Val)}</div>
              </div>
            </article>

            <!-- Card 4: Equalizer Vertical Bars -->
            <article class="s-card">
              <div class="sc-top">
                <span class="sc-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg>
                </span>
                <button type="button" class="sc-arrow" data-go="${esc(c4Go)}" aria-label="Open ${esc(c4Title)}">↗</button>
              </div>
              <div class="sc-mid">
                <h3>${esc(c4Title)}</h3>
                <small>${esc(c4Sub)}</small>
              </div>
              <div class="sc-bot">
                <div class="sc-metric">${c4Val}<small>${esc(c4Unit)}</small></div>
                <div class="sc-viz">${buildEqualizerBarsHTML()}</div>
              </div>
            </article>

            <!-- Card 5: 5-Ring Recovery / Collection -->
            <article class="s-card">
              <div class="sc-top">
                <span class="sc-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
                </span>
                <button type="button" class="sc-arrow" data-go="${esc(c5Go)}" aria-label="Open ${esc(c5Title)}">↗</button>
              </div>
              <div class="sc-mid">
                <h3>${esc(c5Title)}</h3>
                <small>${esc(c5Sub)}</small>
              </div>
              <div class="sc-bot">
                <div class="sc-metric">${c5Val}<small>${esc(c5Unit)}</small></div>
                <div class="sc-viz">${buildFiveRingsHTML(c5RingIdx)}</div>
              </div>
            </article>

            <!-- Card 6: Rhythmic Pulse Wave -->
            <article class="s-card">
              <div class="sc-top">
                <span class="sc-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/></svg>
                </span>
                <button type="button" class="sc-arrow" data-go="${esc(c6Go)}" aria-label="Open ${esc(c6Title)}">↗</button>
              </div>
              <div class="sc-mid">
                <h3>${esc(c6Title)}</h3>
                <small>${esc(c6Sub)}</small>
              </div>
              <div class="sc-bot">
                <div class="sc-metric">${c6Val}<small>${esc(c6Unit)}</small></div>
                <div class="sc-viz">${buildPulseWaveSVG()}</div>
              </div>
            </article>

          </div>
        </div>

        <!-- ROW 3: SCULPTED OBSIDIAN PROGRAM & OPERATIONS DOCK -->
        <section class="sd-program-dock ${S.dockCollapsed ? 'collapsed' : ''}" id="program-dock" aria-label="Program and Performance Dock">
          <!-- Signature Sculpted Center Notch -->
          <div class="sd-dock-notch">
            <svg class="notch-curve" viewBox="0 0 82 22" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 0 H82 C68 0, 62 21, 41 21 C20 21, 14 0, 0 0 Z"/>
            </svg>
            <button type="button" class="notch-chevron-btn" id="btn-dock-toggle" aria-label="Toggle Program dock" aria-expanded="${!S.dockCollapsed}">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M18 15l-6-6-6 6"/></svg>
            </button>
          </div>

          <header class="sd-dock-head">
            <div>
              <h2>Program</h2>
              <p>${esc(dockSub)}</p>
            </div>
            <div class="sd-dock-actions">
              ${dockActionsHtml}
            </div>
          </header>

          <div class="sd-dock-body">
            <!-- Left 3 Obsidian Split Pills -->
            <div class="p-pills-stack">
              ${pills.map(([lbl, val]) => `
                <div class="p-stat-pill">
                  <span class="psp-lbl">${esc(lbl)}</span>
                  <span class="psp-tick" aria-hidden="true"></span>
                  <span class="psp-val">${esc(val)}</span>
                </div>`).join('')}
            </div>

            <!-- Frosted Glass Card 1: Teal -->
            <article class="p-glass teal" data-go="${esc(g1.go)}" role="button" tabindex="0">
              <div class="pg-head">
                <span class="pg-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="2.5"/><path d="M7 18c1.5-2.5 3-3.5 5-3.5s3.5 1 5 3.5"/><path d="M5 20h14"/></svg>
                </span>
                <div class="pg-title">
                  <h3>${esc(g1.title)}</h3>
                  <small>${esc(g1.sub)}</small>
                </div>
              </div>
              <div class="pg-metric-row">
                <div class="pg-big">${g1.val}<small>${esc(g1.unit || '%')}</small></div>
                <div class="pg-side-meta">${esc(g1.metaTop)}<strong>${esc(g1.metaBot)}</strong></div>
              </div>
              <div class="pg-bar-track"><div class="pg-bar-fill" style="width:${clamp(Number(g1.barPct != null ? g1.barPct : g1.val) || 0, 0, 100)}%"></div></div>
              <div class="pg-foot">
                <span>${esc(g1.footL)}</span>
                <strong>${esc(g1.footR)}</strong>
              </div>
            </article>

            <!-- Frosted Glass Card 2: Olive -->
            <article class="p-glass olive" data-go="${esc(g2.go)}" role="button" tabindex="0">
              <div class="pg-head">
                <span class="pg-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9.5 4a3.5 3.5 0 0 0-3.5 3.5c0 .9.35 1.72.92 2.34A3.5 3.5 0 0 0 6 12.5a3.5 3.5 0 0 0 3.5 3.5V4z"/><path d="M14.5 4a3.5 3.5 0 0 1 3.5 3.5c0 .9-.35 1.72-.92 2.34.57.62.92 1.44.92 2.66a3.5 3.5 0 0 1-3.5 3.5V4z"/></svg>
                </span>
                <div class="pg-title">
                  <h3>${esc(g2.title)}</h3>
                  <small>${esc(g2.sub)}</small>
                </div>
              </div>
              <div class="pg-metric-row">
                <div class="pg-big">${g2.val}<small>${esc(g2.unit || '%')}</small></div>
                <div class="pg-side-meta">${esc(g2.metaTop)}<strong>${esc(g2.metaBot)}</strong></div>
              </div>
              ${buildOliveRulerHTML(g2.pinIdx != null ? g2.pinIdx : 20)}
              <div class="pg-foot">
                <span>${esc(g2.footL)}</span>
                <strong>${esc(g2.footR)}</strong>
              </div>
            </article>

            <!-- Frosted Glass Card 3: Copper -->
            <article class="p-glass copper" data-go="${esc(g3.go)}" role="button" tabindex="0">
              <div class="pg-head">
                <span class="pg-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 8V6a2 2 0 0 1 2-2h2M15 4h2a2 2 0 0 1 2 2v2M19 16v2a2 2 0 0 1-2 2h-2M9 20H7a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="2.8"/></svg>
                </span>
                <div class="pg-title">
                  <h3>${esc(g3.title)}</h3>
                  <small>${esc(g3.sub)}</small>
                </div>
              </div>
              <div class="pg-metric-row">
                <div class="pg-big">${g3.val}<small>${esc(g3.unit || '%')}</small></div>
                <div class="pg-side-meta">${esc(g3.metaTop)}<strong>${esc(g3.metaBot)}</strong></div>
              </div>
              ${buildCopperDropCurveSVG()}
              <div class="pg-foot">
                <span>${esc(g3.footL)}</span>
                <strong>${esc(g3.footR)}</strong>
              </div>
            </article>

            <!-- Right Speedometer Dial: Practice Rhythm -->
            <div class="p-gauge-card">
              ${buildPracticeRhythmGaugeSVG(rhythmRatio)}
              <span class="pg-rhythm-lbl">${esc(rhythmLabel)}</span>
              <div class="pg-rhythm-val">${esc(rhythmVal)}<small>${esc(rhythmUnit)}</small></div>
            </div>
          </div>
        </section>

      </div>`;

    // Wire Week Strip & Dock Toggle interactivity
    const prevWk = $('#wk-prev', el);
    const nextWk = $('#wk-next', el);
    if (prevWk) prevWk.onclick = () => { S.weekOffset--; renderDashboard(); };
    if (nextWk) nextWk.onclick = () => { S.weekOffset++; renderDashboard(); };

    $$('[data-wk-date]', el).forEach((btn) => {
      btn.onclick = () => {
        S.selectedDate = btn.dataset.wkDate;
        renderDashboard();
      };
    });

    const dockToggle = $('#btn-dock-toggle', el);
    if (dockToggle) {
      dockToggle.onclick = () => {
        S.dockCollapsed = !S.dockCollapsed;
        Storage.set('gym_dock_collapsed', S.dockCollapsed);
        const dock = $('#program-dock', el);
        if (dock) dock.classList.toggle('collapsed', S.dockCollapsed);
        dockToggle.setAttribute('aria-expanded', String(!S.dockCollapsed));
      };
    }

    // Keyboard activation for clickable cards
    $$('[role="button"][data-go]', el).forEach((card) => {
      card.onkeydown = (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          navigateTo(card.dataset.go);
        }
      };
    });
  }

  /* ==========================================================================
     9. VIEW 2: LIVE ATTENDANCE & QR DESK
     ========================================================================== */

  function findLocalMemberByQuery(cleanQ) {
    const upper = cleanQ.toUpperCase();
    if (memberIndex.has(upper)) return memberIndex.get(upper);
    const qLower = cleanQ.toLowerCase();
    const qDigits = cleanQ.replace(/\D/g, '');
    return (D.members || []).find((m) =>
      m.FullName.toLowerCase().includes(qLower) ||
      (qDigits.length >= 4 && String(m.Phone).replace(/\D/g, '').includes(qDigits))
    ) || null;
  }

  async function runMemberScan(query) {
    const cleanQ = String(query || '').trim();
    if (!cleanQ) {
      toast('Scan a QR pass or enter a Member ID, Phone, or Name.', 'err');
      return;
    }

    const instantHit = findLocalMemberByQuery(cleanQ);
    if (instantHit) {
      const openRow = (D.attendance || []).find((a) => a.MemberID === instantHit.MemberID && !a.CheckOutTime);
      S.scan = {
        member: instantHit,
        daysRemaining: instantHit.daysRemaining,
        status: instantHit.liveStatus,
        inside: Boolean(openRow),
        activeAttendanceId: openRow ? openRow.AttendanceID : '',
        balanceDue: Number(instantHit.BalanceDue || 0)
      };
      if (S.view !== 'attendance') navigateTo('attendance');
      else renderAttendance();
    }

    if (!String(S.token).startsWith('LOCAL_')) {
      try {
        const liveScan = await apiCall('scan_member', { query: cleanQ }, { noQueue: true });
        S.scan = liveScan;
        if (S.view !== 'attendance') navigateTo('attendance');
        else renderAttendance();
      } catch (err) {
        if (!instantHit || !/Unable to reach/i.test(err.message)) {
          S.scan = null;
          toast(err.message, 'err');
          if (S.view === 'attendance') renderAttendance();
        }
      }
    }

    const input = $('#scan-q');
    if (input) input.focus();
  }

  function renderAttendance() {
    const el = $('#v-attendance');
    const isDesk = hasRole('ADMIN', 'RECEPTIONIST');
    const allToday = D.attendance || [];
    const insideList = allToday.filter((a) => !a.CheckOutTime);
    const outList = allToday.filter((a) => Boolean(a.CheckOutTime));
    const filtered = S.attTab === 'INSIDE' ? insideList : S.attTab === 'OUT' ? outList : allToday;

    let verifyCardHtml = '';
    if (S.scan && S.scan.member) {
      const m = S.scan.member;
      const isExpired = m.liveStatus === 'EXPIRED';
      const due = Number(S.scan.balanceDue || 0);
      const tone = isExpired ? 'bad' : (m.liveStatus === 'ACTIVE' ? 'ok' : 'warn');

      const waMsg = `Hi ${m.FullName}, reminder from ${gymName()} (${m.MemberID}): ` +
        (isExpired ? `Your ${m.PlanName} plan expired on ${m.ExpiryDate}. ` : `Your plan is valid until ${m.ExpiryDate}. `) +
        (due > 0 ? `Pending fee balance: ${cur(due)}. ` : '') +
        `Please connect with the front desk. Thank you!`;

      verifyCardHtml = `
        <div class="verify ${tone}">
          <div class="av">${initials(m.FullName)}</div>
          <div style="flex:1;min-width:200px">
            <h3 style="font-size:16px;font-weight:700">${esc(m.FullName)}</h3>
            <div class="mute"><span class="mono">${esc(m.MemberID)}</span> · ${esc(m.PlanName)} · Locker ${esc(m.LockerNo || '—')}</div>
            <div style="margin:7px 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              ${pill(m.liveStatus)}
              <strong style="font-size:12px">${esc(formatStatusSummary(m))}</strong>
              ${S.scan.inside ? pill('INSIDE') : ''}
            </div>
            ${isDesk && due > 0 ? `<div style="color:var(--rose);font-weight:700;font-size:12px">⚠ Pending Balance Due: ${cur(due)}</div>` : ''}
          </div>
          <div class="acts">
            ${isDesk && !S.scan.inside
              ? `<button type="button" class="btn ${isExpired ? 'org' : ''}" data-act="checkin" data-id="${esc(m.MemberID)}" data-bad="${isExpired ? '1' : '0'}">${isExpired ? 'Override & Mark Check-In' : '✓ Mark Check-In'}</button>`
              : ''}
            ${isDesk && S.scan.inside
              ? `<button type="button" class="btn org" data-act="checkout" data-mid="${esc(m.MemberID)}">Mark Check-Out</button>`
              : ''}
            ${isDesk && due > 0
              ? `<button type="button" class="btn ghost" data-act="collect" data-id="${esc(m.MemberID)}">Collect Fee</button>`
              : ''}
            ${isDesk && (isExpired || m.liveStatus === 'EXPIRING_SOON' || due > 0)
              ? `<a class="btn wa" target="_blank" rel="noopener" href="${waUrl(m.Phone, waMsg)}">WhatsApp Remind</a>`
              : ''}
            <button type="button" class="btn soft sm" id="clear-scan">Dismiss</button>
          </div>
        </div>`;
    }

    el.innerHTML =
      viewHeader(
        'Live Attendance & QR Floor Desk',
        `${insideList.length} inside now · ${allToday.length} total check-ins today · USB barcode/QR wedge ready`
      ) +
      `<search>
         <div class="scan">
           <div class="scan-ic" aria-hidden="true">⌖</div>
           <input id="scan-q" type="search" placeholder="Scan QR / Barcode or type GYM-1001, phone, or member name…" autocomplete="off" aria-label="Scan member QR or search">
           <button type="button" class="btn" data-act="scan">Verify ↗</button>
         </div>
       </search>
       ${verifyCardHtml}
       <div class="vh">
         <div><h2>Today's Attendance Ledger</h2><small>${todayStr()} verified entry &amp; session durations</small></div>
         <div class="seg" id="att-seg" role="tablist">
           <button type="button" data-t="INSIDE" class="${S.attTab === 'INSIDE' ? 'on' : ''}">Inside (${insideList.length})</button>
           <button type="button" data-t="ALL" class="${S.attTab === 'ALL' ? 'on' : ''}">All Today (${allToday.length})</button>
           <button type="button" data-t="OUT" class="${S.attTab === 'OUT' ? 'on' : ''}">Checked Out (${outList.length})</button>
         </div>
       </div>` +
      (filtered.length
        ? `<div tabindex="0" role="region" aria-label="Today's attendance log" class="table-wrapper">
             <table class="tbl">
               <thead>
                 <tr>
                   <th scope="col">Member</th>
                   <th scope="col">Plan</th>
                   <th scope="col">Check-In</th>
                   <th scope="col">Check-Out</th>
                   <th scope="col">Duration</th>
                   <th scope="col">Access</th>
                   <th scope="col">Status</th>
                   <th scope="col">Action</th>
                 </tr>
               </thead>
               <tbody>
                 ${filtered.map((a) => `
                   <tr>
                     <td><strong>${esc(a.MemberName)}</strong><br><span class="mute mono">${esc(a.MemberID)}</span></td>
                     <td>${esc(a.PlanName)}</td>
                     <td class="mono"><b>${esc(a.CheckInTime)}</b></td>
                     <td class="mono">${esc(a.CheckOutTime || '—')}</td>
                     <td class="mono">${a.DurationMins ? esc(a.DurationMins) + 'm' : '—'}</td>
                     <td>${pill(a.AccessStatus || 'GRANTED')}</td>
                     <td>${pill(a.CheckOutTime ? 'CHECKED_OUT' : 'INSIDE')}</td>
                     <td>
                       ${isDesk && !a.CheckOutTime
                         ? `<button type="button" class="btn sm soft" data-act="checkout" data-aid="${esc(a.AttendanceID)}">Check-Out</button>`
                         : `<span class="mute">@${esc(a.MarkedBy || 'desk')}</span>`}
                     </td>
                   </tr>`).join('')}
               </tbody>
             </table>
           </div>`
        : emptyState('No attendance entries in this tab yet.'));

    const scanInput = $('#scan-q');
    if (scanInput) {
      scanInput.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          runMemberScan(scanInput.value);
        }
      });
    }
    const clr = $('#clear-scan');
    if (clr) clr.onclick = () => { S.scan = null; renderAttendance(); };
    $$('#att-seg button').forEach((b) => {
      b.onclick = () => { S.attTab = b.dataset.t; renderAttendance(); };
    });
  }

  /* ==========================================================================
     10. VIEW 3: MEMBERS DIRECTORY & DIGITAL QR PASS
     ========================================================================== */

  function buildPassCardHTML(m) {
    const s = D.settings || {};
    return `
      <div class="idcard">
        <h3>${esc(gymName())}</h3>
        <small>${esc(s.tagline || 'Official Digital Gym Pass')}</small>
        <div class="nm">${esc(m.FullName)}</div>
        <small><b class="mono">${esc(m.MemberID)}</b> · ${esc(m.PlanName)}</small>
        <div class="id-codes">
          <div class="id-qr">${generateQRCodeSVG(m.MemberID)}</div>
          <div class="id-bar">${generateBarcodeSVG(m.MemberID)}</div>
        </div>
        <small><b>Valid Until: ${esc(m.ExpiryDate)}</b></small>
        <small>${esc(s.phone || '')} · Present at Reception Scanner</small>
      </div>`;
  }

  function triggerPrintElement(targetEl) {
    $$('.active-print').forEach((el) => el.classList.remove('active-print'));
    targetEl.classList.add('active-print');
    const cleanup = () => {
      targetEl.classList.remove('active-print');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => window.print(), 70);
  }

  function printMemberPass(member) {
    const target = $('#print-member-pass');
    target.innerHTML = buildPassCardHTML(member);
    triggerPrintElement(target);
  }

  function openPassModal(memberId) {
    const m = findMember(memberId);
    if (!m) return;
    openModal(
      `Digital QR Gym Pass · ${m.MemberID}`,
      buildPassCardHTML(m) +
      `<div class="mfoot">
         <button type="button" class="btn soft" data-act="close">Close</button>
         <button type="button" class="btn" id="btn-print-pass">🖨 Print QR Pass Card</button>
       </div>`
    );
    $('#btn-print-pass').onclick = () => printMemberPass(m);
  }

  let searchRaf = null;
  function renderMembers() {
    const el = $('#v-members');
    const isDesk = hasRole('ADMIN', 'RECEPTIONIST');
    const isAdmin = hasRole('ADMIN');
    const isTrainer = hasRole('TRAINER');
    const query = S.search.trim().toLowerCase();

    const members = (D.members || []).filter((m) => {
      const statusOk = S.filter === 'ALL' || m.liveStatus === S.filter;
      const searchOk = !query || `${m.FullName} ${m.MemberID} ${m.Phone} ${m.PlanName} ${m.FitnessGoal}`.toLowerCase().includes(query);
      return statusOk && searchOk;
    });

    const rowsHtml = members.map((m) => {
      const due = Number(m.BalanceDue || 0);
      const metaLine = isTrainer
        ? `<small><span class="mono">${esc(m.MemberID)}</span> · Goal: <b>${esc(m.FitnessGoal || 'General Fitness')}</b> · ${esc(m.Gender)}, ${esc(m.Age)}y (${esc(m.BloodGroup || '—')})</small>`
        : `<small><span class="mono">${esc(m.MemberID)}</span> · ${esc(m.Phone)} · Exp ${esc(m.ExpiryDate)}${due > 0 ? ` · <b style="color:var(--rose)">Due ${cur(due)}</b>` : ''}</small>`;

      const actions = isDesk
        ? `<button type="button" class="btn sm soft" data-act="pass" data-id="${esc(m.MemberID)}">▣ QR Pass</button>
           ${due > 0 ? `<button type="button" class="btn sm ghost" data-act="collect" data-id="${esc(m.MemberID)}">₹ Collect</button>` : ''}
           <button type="button" class="btn sm" data-act="renew" data-id="${esc(m.MemberID)}">Renew</button>
           <button type="button" class="btn sm soft" data-act="editm" data-id="${esc(m.MemberID)}">Edit</button>
           ${isAdmin ? `<button type="button" class="btn sm ghost" data-act="openlab" data-id="${esc(m.MemberID)}">AI Lab</button>` : ''}
           ${isAdmin ? `<button type="button" class="btn sm red" data-act="archive" data-id="${esc(m.MemberID)}">Archive</button>` : ''}`
        : `<button type="button" class="btn sm soft" data-act="pass" data-id="${esc(m.MemberID)}">QR Pass</button>
           <button type="button" class="btn sm soft" data-act="openlab" data-id="${esc(m.MemberID)}">AI Lab</button>
           <button type="button" class="btn sm ghost" data-act="openpt" data-id="${esc(m.MemberID)}">Program</button>`;

      return listRow(
        Math.abs(m.daysRemaining),
        m.daysRemaining < 0 ? 'overdue' : 'days',
        esc(m.FullName),
        metaLine,
        `<div>${pill(m.liveStatus)}<div class="mute" style="margin-top:3px">${esc(m.PlanName)}</div></div>`,
        actions
      );
    }).join('');

    el.innerHTML =
      viewHeader(
        'Members & Digital Passes',
        isTrainer
          ? `Assigned athlete profiles (${members.length})`
          : `${members.length} active member record(s)`,
        `<input id="m-search" type="search" placeholder="Search name, GYM-ID, phone…" value="${esc(S.search)}" aria-label="Filter members">
         <div class="seg" id="m-seg">
           ${[['ALL', 'All'], ['ACTIVE', 'Active'], ['EXPIRING_SOON', 'Expiring'], ['EXPIRED', 'Expired']]
             .map(([code, lbl]) => `<button type="button" data-f="${code}" class="${S.filter === code ? 'on' : ''}">${lbl}</button>`)
             .join('')}
         </div>
         ${isDesk ? `<button type="button" class="btn" data-act="admit">＋ New Admission</button>` : ''}`
      ) +
      `<div class="rows-list">${rowsHtml || emptyState('No members match the selected filter criteria.')}</div>`;

    const sInput = $('#m-search');
    sInput.oninput = (e) => {
      S.search = e.target.value;
      const pos = e.target.selectionStart;
      if (searchRaf) cancelAnimationFrame(searchRaf);
      searchRaf = requestAnimationFrame(() => {
        renderMembers();
        const nextInput = $('#m-search');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    };

    $$('#m-seg button').forEach((btn) => {
      btn.onclick = () => { S.filter = btn.dataset.f; renderMembers(); };
    });
  }

  function openMemberModal(mode, memberId = '') {
    const m = memberId ? (findMember(memberId) || {}) : {};
    const activePlans = (D.plans || []).filter((p) => p.Status !== 'INACTIVE');
    const trainerChoices = (D.trainers || [])
      .filter((t) => t.Role === 'TRAINER')
      .map((t) => t.FullName);
    if (!trainerChoices.length) trainerChoices.push('Coach Arjun Singh');
    if (m.AssignedTrainer && !trainerChoices.includes(m.AssignedTrainer)) {
      trainerChoices.unshift(m.AssignedTrainer);
    }

    const startDefault = todayStr();
    const includePlanAllocation = mode !== 'edit';

    const planSection = includePlanAllocation
      ? `<hr style="border:0;border-top:1px solid var(--border);margin:10px 0 12px">
         ${selectField(
           'planId',
           'Membership Plan Tier',
           activePlans.map((p) => [p.PlanID, `${p.PlanName} (${p.DurationDays} Days) — ${cur(p.Price)}`]),
           m.PlanID || (activePlans[0] && activePlans[0].PlanID)
         )}
         <div class="grid2">
           ${field('startDate', 'Start Date', startDefault, 'date', 'required')}
           <div class="field"><label for="exp-calc">Calculated Expiry Date</label><input id="exp-calc" type="text" class="mono" readonly></div>
         </div>
         <div class="grid2">
           ${field('paid', 'Initial Fee Paid Now', activePlans[0] ? activePlans[0].Price : '0', 'number', 'min="0" required')}
           ${selectField('paymentMode', 'Payment Mode', ['CASH', 'UPI', 'CARD', 'BANK'], 'UPI')}
         </div>
         ${field('referenceNo', 'UPI / Card Transaction Reference (optional)', '')}`
      : '';

    const modalTitle = mode === 'new'
      ? 'New Member Admission'
      : mode === 'renew'
        ? `Renew Membership · ${m.FullName} (${m.MemberID})`
        : `Edit Member Profile · ${m.MemberID}`;

    openModal(
      modalTitle,
      `<input type="hidden" name="mode" value="${esc(mode)}">
       <input type="hidden" name="memberId" value="${esc(memberId)}">
       <div class="grid2">
         ${field('fullName', 'Full Name', m.FullName || '', 'text', 'required placeholder="e.g. Aarav Kulkarni"')}
         ${field('phone', 'Mobile Number (WhatsApp)', m.Phone || '', 'tel', 'required placeholder="+919876543210"')}
         ${field('email', 'Email Address', m.Email || '', 'email', 'placeholder="member@example.com"')}
         ${selectField('gender', 'Gender', ['Male', 'Female', 'Other'], m.Gender || 'Male')}
         ${field('age', 'Age', m.Age || '26', 'number', 'min="12" max="95"')}
         ${selectField('bloodGroup', 'Blood Group', ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'], m.BloodGroup || 'O+')}
         ${field('emergencyContact', 'Emergency Contact', m.EmergencyContact || '', 'tel')}
         ${field('fitnessGoal', 'Primary Fitness Goal', m.FitnessGoal || 'Strength & Conditioning')}
         ${selectField('assignedTrainer', 'Assigned Floor Trainer', trainerChoices, m.AssignedTrainer || trainerChoices[0])}
         ${field('lockerNo', 'Locker Number', m.LockerNo || '')}
       </div>
       ${planSection}`,
      async (form) => {
        const res = await apiCall('save_member', { ...form, includeBootstrap: true });
        closeModal();
        toast(mode === 'new' ? 'New member admitted!' : mode === 'renew' ? 'Membership renewed!' : 'Profile updated!');
        if (res.receipt) S.feesKey = '';
        await hydrateOrRefresh(res);
        if (res.receipt) openReceiptModal(res.receipt);
      },
      mode === 'new' ? 'Complete Admission' : mode === 'renew' ? 'Confirm Renewal' : 'Save Profile'
    );

    if (includePlanAllocation) {
      const planSel = $('#f-planId');
      const startInp = $('#f-startDate');
      const paidInp = $('#f-paid');
      const expOut = $('#exp-calc');

      const syncPlanPreview = (updatePaidAmount) => {
        const chosen = activePlans.find((p) => p.PlanID === planSel.value);
        if (chosen && startInp.value) {
          expOut.value = addDays(startInp.value, Number(chosen.DurationDays));
          if (updatePaidAmount) {
            const carry = mode === 'renew' ? Number(m.BalanceDue || 0) : 0;
            paidInp.value = Number(chosen.Price) + carry;
          }
        }
      };

      planSel.onchange = () => syncPlanPreview(true);
      startInp.onchange = () => syncPlanPreview(false);
      syncPlanPreview(true);
    }
  }

  /* ==========================================================================
     11. VIEW 4: PLANS, SWR FEE LEDGER & 80mm RECEIPT ENGINE
     ========================================================================== */

  function buildReceiptInnerHTML(r) {
    const s = D.settings || {};
    return `
      <div class="rc-c">
        <strong style="font-size:14px">${esc(gymName().toUpperCase())}</strong><br>
        ${esc(s.address || '')}<br>
        Tel: ${esc(s.phone || '')}
      </div>
      <hr>
      <div class="rc-r"><span>Receipt:</span><b>${esc(r.ReceiptNo)}</b></div>
      <div class="rc-r"><span>Date:</span><span>${esc(r.Date)}</span></div>
      <div class="rc-r"><span>Member:</span><span>${esc(r.MemberName)}</span></div>
      <div class="rc-r"><span>Member ID:</span><b>${esc(r.MemberID)}</b></div>
      <div class="rc-r"><span>Plan:</span><span>${esc(r.PlanName)}</span></div>
      <hr>
      <div class="rc-r"><span>Amount Paid:</span><b>${cur(r.AmountPaid)}</b></div>
      <div class="rc-r"><span>Discount:</span><span>${cur(r.Discount || 0)}</span></div>
      <div class="rc-r"><span>Mode:</span><span>${esc(r.PaymentMode)}</span></div>
      ${r.ReferenceNo ? `<div class="rc-r"><span>Ref No:</span><span>${esc(r.ReferenceNo)}</span></div>` : ''}
      <hr>
      <div class="rc-r"><span>Balance Due:</span><b>${cur(r.BalanceAfter)}</b></div>
      <hr>
      <div class="rc-c">
        Collected by: @${esc(r.CollectedBy)}<br>
        ${esc(s.tagline || 'Train Hard. Track Smart.')}<br>
        *** THANK YOU ***
      </div>`;
  }

  function printFeeReceipt(receipt) {
    const target = $('#print-fee-receipt');
    target.innerHTML = buildReceiptInnerHTML(receipt);
    triggerPrintElement(target);
  }

  function openReceiptModal(receipt) {
    openModal(
      `80mm Thermal Fee Receipt · ${receipt.ReceiptNo}`,
      `<div class="rcpt" style="margin:0 auto;border:1px dashed #a2a7b3;border-radius:12px">${buildReceiptInnerHTML(receipt)}</div>
       <div class="mfoot">
         <button type="button" class="btn soft" data-act="close">Close</button>
         <button type="button" class="btn" id="btn-print-rcpt">🖨 Print 80mm Receipt</button>
       </div>`
    );
    $('#btn-print-rcpt').onclick = () => printFeeReceipt(receipt);
  }

  let inflightFees = null;
  async function renderFees() {
    const el = $('#v-fees');
    const isAdmin = hasRole('ADMIN');

    const plansHtml = (D.plans || []).map((p, idx) => `
      <div class="plan ${idx === 1 ? 'featured' : ''}">
        <div>
          <small>${esc(p.DurationDays)} Days · ${esc(p.PTSessionsIncluded || 0)} PT Sessions ${p.Status === 'INACTIVE' ? '· INACTIVE' : ''}</small>
          <b>${cur(p.Price)}</b>
          <h4>${esc(p.PlanName)}</h4>
          <small>${esc(p.Description || '')}</small>
        </div>
        ${isAdmin ? `<div style="margin-top:14px"><button type="button" class="btn sm ${idx === 1 ? 'soft' : 'ghost'}" data-act="plan" data-id="${esc(p.PlanID)}">Edit Plan</button></div>` : ''}
      </div>`).join('');

    const membersWithDues = (D.members || []).filter((m) => Number(m.BalanceDue || 0) > 0);
    const duesHtml = membersWithDues.length
      ? membersWithDues.map((m) =>
          listRow(
            cur(m.BalanceDue),
            'DUE',
            esc(m.FullName),
            `<small><span class="mono">${esc(m.MemberID)}</span> · ${esc(m.PlanName)} · Paid ${cur(m.PaidAmount)} of ${cur(m.TotalFee)}</small>`,
            pill(m.liveStatus),
            `<button type="button" class="btn sm" data-act="collect" data-id="${esc(m.MemberID)}">Collect Fee</button>
             <a class="btn sm wa" target="_blank" rel="noopener" href="${waUrl(m.Phone, `Hi ${m.FullName}, friendly fee reminder from ${gymName()}: ${cur(m.BalanceDue)} is pending on your ${m.PlanName} membership (${m.MemberID}). Please pay via UPI/Cash at the front desk. Thank you!`)}">WhatsApp</a>`
          )
        ).join('')
      : emptyState('Zero pending fee dues! All active accounts are settled.');

    el.innerHTML =
      viewHeader(
        'Membership Plans & Analytics',
        'Standardized pricing packages and PT entitlements',
        isAdmin ? `<button type="button" class="btn" data-act="plan">＋ Add Plan Tier</button>` : ''
      ) +
      `<div class="plans">${plansHtml || emptyState('No membership plans configured.')}</div>` +
      viewHeader(
        `Pending Fee Dues (${membersWithDues.length})`,
        'Collect outstanding balances or send 1-click WhatsApp reminders',
        `<button type="button" class="btn" data-act="collect">₹ Collect Fee</button>`
      ) +
      `<div class="rows-list" style="margin-bottom:24px">${duesHtml}</div>` +
      viewHeader(
        'Fee Receipt Ledger',
        'Audited transactions with instant 80mm thermal reprint',
        `<input id="fee-q" type="search" class="fee-search-inp" placeholder="Filter receipt or member…" value="${esc(S.feeSearch)}">
         <input id="fee-from" type="date" class="fee-date-inp" value="${esc(S.feeFrom)}" aria-label="From date">
         <input id="fee-to" type="date" class="fee-date-inp" value="${esc(S.feeTo)}" aria-label="To date">
         <button type="button" class="btn sm soft" id="fee-filter-btn">Apply Dates</button>`
      ) +
      `<div id="ledger-box"></div>`;

    const paintFeeLedgerTable = () => {
      const box = $('#ledger-box');
      if (!box) return;
      if (!S.fees) {
        box.innerHTML = emptyState('Loading fee receipts…');
        return;
      }
      const fq = S.feeSearch.trim().toLowerCase();
      const rows = (S.fees || []).filter((f) =>
        !fq || `${f.ReceiptNo} ${f.MemberName} ${f.MemberID} ${f.PaymentMode}`.toLowerCase().includes(fq)
      );
      box.innerHTML = rows.length
        ? `<div tabindex="0" role="region" aria-label="Fee receipts ledger" class="table-wrapper">
             <table class="tbl">
               <thead>
                 <tr>
                   <th scope="col">Receipt No</th>
                   <th scope="col">Date</th>
                   <th scope="col">Member</th>
                   <th scope="col">Plan</th>
                   <th scope="col">Paid</th>
                   <th scope="col">Discount</th>
                   <th scope="col">Mode</th>
                   <th scope="col">Balance After</th>
                   <th scope="col">Receipt</th>
                 </tr>
               </thead>
               <tbody>
                 ${rows.map((f) => `
                   <tr>
                     <td class="mono"><strong>${esc(f.ReceiptNo)}</strong></td>
                     <td class="mono">${esc(f.Date)}</td>
                     <td><strong>${esc(f.MemberName)}</strong><br><span class="mute mono">${esc(f.MemberID)}</span></td>
                     <td>${esc(f.PlanName)}</td>
                     <td class="mono"><strong>${cur(f.AmountPaid)}</strong></td>
                     <td class="mono">${cur(f.Discount || 0)}</td>
                     <td>${esc(f.PaymentMode)}</td>
                     <td class="mono">${Number(f.BalanceAfter) > 0 ? `${pill('DUE')} ${cur(f.BalanceAfter)}` : pill('PAID')}</td>
                     <td><button type="button" class="btn sm soft" data-act="receipt" data-id="${esc(f.ReceiptNo)}">🖨 Reprint</button></td>
                   </tr>`).join('')}
               </tbody>
             </table>
           </div>`
        : emptyState('No fee receipts match this filter.');
    };

    paintFeeLedgerTable();

    const loadLedger = async (force = false) => {
      const reqKey = `${S.feeFrom}|${S.feeTo}`;
      if (!force && S.fees && S.feesKey === reqKey) return;
      if (inflightFees) return inflightFees;
      inflightFees = (async () => {
        try {
          const res = await apiCall('get_fees', { from: S.feeFrom, to: S.feeTo }, { noQueue: true });
          S.fees = res.fees || [];
          S.feesKey = reqKey;
          Storage.set('gym_fees_cache', S.fees);
        } catch (err) {
          if (!S.fees) S.fees = [];
          toast(err.message, 'err');
        } finally {
          inflightFees = null;
        }
        if (S.view === 'fees') paintFeeLedgerTable();
      })();
      return inflightFees;
    };

    $('#fee-q').oninput = (e) => { S.feeSearch = e.target.value; paintFeeLedgerTable(); };
    $('#fee-filter-btn').onclick = () => {
      S.feeFrom = $('#fee-from').value;
      S.feeTo = $('#fee-to').value;
      loadLedger(true);
    };

    await loadLedger(false);
  }

  function openCollectFeeModal(preselectedId = '') {
    const dueMembers = (D.members || []).filter((m) => Number(m.BalanceDue || 0) > 0);
    if (!dueMembers.length) {
      toast('All members have zero pending balance due.');
      return;
    }
    const maxDisc = hasRole('ADMIN') ? 100 : 15;
    const initialMember = dueMembers.find((m) => m.MemberID === preselectedId) || dueMembers[0];

    openModal(
      'Collect Membership Fee',
      `${selectField(
        'memberId',
        'Select Member with Pending Balance',
        dueMembers.map((m) => [m.MemberID, `${m.FullName} (${m.MemberID}) — Balance Due: ${cur(m.BalanceDue)}`]),
        initialMember.MemberID
      )}
      <div class="grid2">
        ${field('amount', 'Amount Collected (₹)', initialMember.BalanceDue, 'number', 'required min="0"')}
        ${field('discountPct', `Discount % (Role Max: ${maxDisc}%)`, '0', 'number', `min="0" max="${maxDisc}" step="1"`)}
        ${selectField('mode', 'Payment Mode', ['UPI', 'CASH', 'CARD', 'BANK'], 'UPI')}
        ${field('reference', 'UTR / Transaction Reference', '')}
      </div>
      <p id="fee-calc-hint" class="mute" style="margin-top:4px"></p>`,
      async (form) => {
        const res = await apiCall('collect_fee', { ...form, includeBootstrap: true });
        closeModal();
        if (res.queued) return;
        toast(`Receipt ${res.receipt.ReceiptNo} generated!`);
        if (S.fees && res.receipt) {
          S.fees.unshift(res.receipt);
          Storage.set('gym_fees_cache', S.fees);
        } else {
          S.feesKey = '';
        }
        await hydrateOrRefresh(res);
        openReceiptModal(res.receipt);
      },
      'Collect & Print 80mm Receipt'
    );

    const memSel = $('#f-memberId');
    const amtInp = $('#f-amount');
    const discInp = $('#f-discountPct');
    const hintEl = $('#fee-calc-hint');

    const recalc = (resetAmt) => {
      const m = dueMembers.find((x) => x.MemberID === memSel.value) || initialMember;
      const bal = Number(m.BalanceDue || 0);
      const pct = Math.min(maxDisc, Math.max(0, Number(discInp.value || 0)));
      const discAmt = Math.round((bal * pct) / 100);
      if (resetAmt) amtInp.value = Math.max(0, bal - discAmt);
      const paid = Number(amtInp.value || 0);
      const after = Math.max(0, bal - paid - discAmt);
      hintEl.textContent = `Balance Due: ${cur(bal)} · Discount: ${cur(discAmt)} · Remaining After Payment: ${cur(after)}`;
    };

    memSel.onchange = () => recalc(true);
    discInp.oninput = () => recalc(true);
    amtInp.oninput = () => recalc(false);
    recalc(false);
  }

  function openPlanModal(planId = '') {
    const p = (D.plans || []).find((x) => x.PlanID === planId) || {};
    openModal(
      planId ? `Edit Plan · ${p.PlanID}` : 'Create Membership Plan',
      `<input type="hidden" name="planId" value="${esc(planId)}">
       ${field('planName', 'Plan Name', p.PlanName || '', 'text', 'required placeholder="e.g. Quarterly Gold"')}
       <div class="grid2">
         ${field('durationDays', 'Duration (Days)', p.DurationDays || '30', 'number', 'required min="1"')}
         ${field('price', 'Plan Fee (₹)', p.Price || '1500', 'number', 'required min="1"')}
         ${field('ptSessions', 'Included PT Sessions', p.PTSessionsIncluded || '0', 'number', 'min="0"')}
         ${selectField('status', 'Status', ['ACTIVE', 'INACTIVE'], p.Status || 'ACTIVE')}
       </div>
       ${field('description', 'Benefits & Description', p.Description || '')}`,
      async (form) => {
        const res = await apiCall('save_plan', { ...form, includeBootstrap: true }, { noQueue: true });
        closeModal();
        toast('Membership plan saved.');
        await hydrateOrRefresh(res);
      },
      'Save Plan'
    );
  }

  /* ==========================================================================
     12. VIEW 5: PROGRAM, PERSONAL TRAINING & WORKOUT PLANS
     ========================================================================== */

  function renderPT() {
    const el = $('#v-pt');
    const members = D.members || [];
    if (!members.length) {
      el.innerHTML = viewHeader('Program & Personal Training') + emptyState('No assigned members found for your profile.');
      return;
    }

    if (!S.ptMember || !members.some((m) => m.MemberID === S.ptMember)) {
      S.ptMember = members[0].MemberID;
    }

    const m = findMember(S.ptMember) || members[0];
    const wp = (D.workouts || []).find((w) => w.MemberID === m.MemberID);
    const sessions = (D.pt || []).filter((s) => s.MemberID === m.MemberID);
    const splitBlocks = wp && wp.WorkoutSplit ? wp.WorkoutSplit.split('|').map((b) => b.trim()).filter(Boolean) : [];

    el.innerHTML =
      viewHeader(
        'Program & Personal Training',
        'Athlete training microcycles, nutrition protocols, and 1-on-1 coaching logs',
        `<select id="pt-member-sel" class="pill-select" aria-label="Select member">
           ${members.map((x) => `<option value="${esc(x.MemberID)}" ${x.MemberID === m.MemberID ? 'selected' : ''}>${esc(x.FullName)} (${esc(x.MemberID)})</option>`).join('')}
         </select>
         <button type="button" class="btn soft" data-act="openlab" data-id="${esc(m.MemberID)}">✦ AI Lab</button>
         <button type="button" class="btn soft" data-act="workout" data-id="${esc(m.MemberID)}">✎ Edit Split &amp; Diet</button>
         <button type="button" class="btn" data-act="ptlog" data-id="${esc(m.MemberID)}">＋ Log PT Session</button>`
      ) +
      `<div class="verify ok" style="margin-bottom:18px">
         <div class="av">${initials(m.FullName)}</div>
         <div style="flex:1;min-width:190px">
           <h3 style="font-size:15.5px;font-weight:700">${esc(m.FullName)} <span class="mute mono">(${esc(m.MemberID)})</span></h3>
           <div class="mute">Goal: <b>${esc(m.FitnessGoal || 'General Fitness')}</b> · Target Weight: <b>${esc(wp && wp.TargetWeight ? wp.TargetWeight + ' kg' : 'Not set')}</b> · Coach: ${esc(m.AssignedTrainer || '—')}</div>
         </div>
         <div>${pill(m.liveStatus)}</div>
       </div>

       <div class="grid2" style="margin-bottom:20px">
         <div class="kpi">
           <small>Assigned Workout Split</small>
           <p style="margin-top:8px;font-size:13px;font-weight:500;color:var(--ink)">${wp && wp.WorkoutSplit ? esc(wp.WorkoutSplit) : 'No workout split assigned yet. Click "Edit Split & Diet" to create one.'}</p>
         </div>
         <div class="kpi">
           <small>Nutrition &amp; Hydration Protocol</small>
           <p style="margin-top:8px;font-size:13px;font-weight:500;color:var(--ink)">${wp && wp.DietNotes ? esc(wp.DietNotes) : 'No diet guidelines recorded yet.'}</p>
         </div>
       </div>

       ${splitBlocks.length ? `
         <div class="vh"><div><h2>Weekly Training Microcycle</h2><small>Day-by-day split breakdown</small></div></div>
         <div class="rows-list" style="margin-bottom:22px">
           ${splitBlocks.map((blk, i) => {
             const [dayLbl, detail] = blk.includes(':') ? blk.split(':') : [`Day ${i + 1}`, blk];
             return listRow(
               esc(dayLbl.trim().slice(0, 4)),
               'SPLIT',
               esc(detail ? detail.trim() : blk),
               `<small>Athlete: ${esc(m.FullName)} · ${esc(m.FitnessGoal)}</small>`,
               `<span>⚡ ${esc(dayLbl.trim())}</span>`,
               pill('ACTIVE'),
               i === 0
             );
           }).join('')}
         </div>` : ''}

       <div class="vh">
         <div><h2>Completed PT Session History (${sessions.length})</h2><small>Verified coaching logs for ${esc(m.FullName)}</small></div>
       </div>
       <div class="rows-list">
         ${sessions.length
           ? sessions.map((s) =>
               listRow(
                 esc(String(s.Date).slice(8, 10) || 'PT'),
                 esc(String(s.Date).slice(5, 7) + '/' + String(s.Date).slice(2, 4)),
                 esc(s.WorkoutFocus),
                 `<small>${esc(s.Notes || 'Session completed')} · Coach ${esc(s.TrainerName)}</small>`,
                 `<span>PT Session</span>`,
                 pill(s.Status || 'COMPLETED')
               )
             ).join('')
           : emptyState('No personal training sessions logged for this member yet.')}
       </div>`;

    $('#pt-member-sel').onchange = (e) => { S.ptMember = e.target.value; renderPT(); };
  }

  function openWorkoutModal(memberId) {
    const m = findMember(memberId);
    if (!m) return;
    const wp = (D.workouts || []).find((w) => w.MemberID === memberId) || {};
    openModal(
      `Workout & Diet Plan · ${m.FullName}`,
      `<input type="hidden" name="memberId" value="${esc(memberId)}">
       <div class="field">
         <label for="f-split">Weekly Workout Split (separate days with " | ")</label>
         <textarea id="f-split" name="workoutSplit" rows="3" required placeholder="Mon: Push | Tue: Pull | Thu: Legs | Sat: Conditioning">${esc(wp.WorkoutSplit || '')}</textarea>
       </div>
       <div class="field">
         <label for="f-diet">Diet &amp; Hydration Notes</label>
         <textarea id="f-diet" name="dietNotes" rows="3" placeholder="Daily calories, protein target, pre/post workout meals…">${esc(wp.DietNotes || '')}</textarea>
       </div>
       ${field('targetWeight', 'Target Body Weight (kg)', wp.TargetWeight || '', 'number', 'step="0.5" min="30" max="250"')}`,
      async (form) => {
        const res = await apiCall('save_workout_plan', { ...form, includeBootstrap: true }, { noQueue: true });
        closeModal();
        toast('Workout & diet plan updated.');
        await hydrateOrRefresh(res);
      },
      'Save Workout Plan'
    );
  }

  function openPTSessionModal(memberId) {
    const m = findMember(memberId);
    if (!m) return;
    openModal(
      `Log PT Session · ${m.FullName}`,
      `<input type="hidden" name="memberId" value="${esc(memberId)}">
       <div class="grid2">
         ${field('date', 'Session Date', todayStr(), 'date', 'required')}
         ${field('focus', 'Workout Focus', '', 'text', 'required placeholder="e.g. Upper Hypertrophy & Core"')}
       </div>
       <div class="field">
         <label for="f-ptnotes">Coach Performance Notes</label>
         <textarea id="f-ptnotes" name="notes" rows="3" placeholder="Sets/reps achieved, form cues, load progression…"></textarea>
       </div>`,
      async (form) => {
        const res = await apiCall('save_pt_session', { ...form, includeBootstrap: true }, { noQueue: true });
        closeModal();
        toast('PT session logged.');
        await hydrateOrRefresh(res);
      },
      'Log Completed Session'
    );
  }

  /* ==========================================================================
     13. VIEW 6: MEMBER SELF-SERVICE PORTAL (QR Pass + Interactive Program)
     ========================================================================== */

  function renderMemberPortal() {
    const el = $('#v-mypass');
    const m = D.member;
    if (!m) {
      el.innerHTML = viewHeader('Program & Digital Pass') + emptyState('No member record is linked to your login. Contact the front desk.');
      return;
    }

    const wp = (D.workouts || [])[0];
    const att = D.attendanceHistory || [];
    const fees = D.fees || [];
    const pts = D.pt || [];

    const splitItems = wp && wp.WorkoutSplit
      ? wp.WorkoutSplit.split('|').map((s) => s.trim()).filter(Boolean)
      : ['Warmup: 10m Mobility & Breathwork', 'Main Block: Compound Strength Sets (4x8)', 'Accessory: Core & Metabolic Finisher (12m)', 'Cooldown: Decompression Stretch & Hydration'];
    const chkStorageKey = `gym_chk_${m.MemberID}_${todayStr()}`;
    const doneIndices = new Set(Storage.get(chkStorageKey, []));
    const pctDone = Math.round((doneIndices.size / Math.max(1, splitItems.length)) * 100);

    el.innerHTML =
      viewHeader(
        'My Program & Digital QR Pass',
        'Present your scannable QR code at reception and check off today’s training blocks',
        `<button type="button" class="btn soft" data-go="progress">✦ Open AI Coach</button>
         <button type="button" class="btn" id="my-print-btn">🖨 Print My Pass</button>`
      ) +
      `<div class="big-pass">
         <div class="pass">
           <div style="font-size:10.5px;opacity:0.68;letter-spacing:0.12em;text-transform:uppercase;font-weight:600">${esc(gymName())}</div>
           <h3 style="font-size:21px;font-weight:400;margin-top:5px">${esc(m.FullName)}</h3>
           <div style="font-size:12px;opacity:0.8"><span class="mono">${esc(m.MemberID)}</span> · ${esc(m.PlanName)}</div>
           <div class="pass-qr-box">
             <div class="qr-svg">${generateQRCodeSVG(m.MemberID)}</div>
             <div class="bar-svg">${generateBarcodeSVG(m.MemberID)}</div>
           </div>
           <div style="font-size:12.5px;font-weight:600">Valid Until: ${esc(m.ExpiryDate)}</div>
           <small style="opacity:0.65">Locker: ${esc(m.LockerNo || '—')} · Coach: ${esc(m.AssignedTrainer || '—')}</small>
         </div>

         <div>
           <div class="kpis">
             <div class="kpi">
               <small>${m.daysRemaining < 0 ? 'Days Overdue' : 'Days Remaining'}</small>
               <b>${Math.abs(m.daysRemaining)}</b>
             </div>
             <div class="kpi">
               <small>Membership Status</small>
               <b style="font-size:15px;margin-top:10px">${pill(m.liveStatus)}</b>
             </div>
             <div class="kpi">
               <small>Balance Due</small>
               <b>${cur(m.BalanceDue)}</b>
             </div>
           </div>

           <div style="border:1px solid var(--border);border-radius:22px;padding:18px 20px;margin-bottom:14px;background:var(--surface-white)">
             <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
               <div>
                 <strong style="font-size:14px;font-weight:600">Interactive Training Program (${todayStr()})</strong>
                 <small class="mute" style="display:block">Tap each block as you complete your session</small>
               </div>
               <span class="mono" style="font-weight:700;color:var(--ink);font-size:13px">${pctDone}% Done</span>
             </div>
             <div class="prog-track"><div class="prog-fill" style="width:${pctDone}%"></div></div>
             <div class="chk-grid" id="my-chk-grid">
               ${splitItems.map((item, idx) => `
                 <button type="button" class="chk-item ${doneIndices.has(idx) ? 'done' : ''}" data-chk-idx="${idx}">
                   <span class="chk-box">✓</span>
                   <div>
                     <strong style="font-size:12.5px;display:block">${esc(item.split(':')[0])}</strong>
                     ${item.includes(':') ? `<small class="mute">${esc(item.split(':').slice(1).join(':').trim())}</small>` : ''}
                   </div>
                 </button>`).join('')}
             </div>
           </div>

           <div class="kpi">
             <small>Assigned Nutrition &amp; Recovery Protocol</small>
             <p style="margin-top:6px;font-weight:500;color:var(--ink)">${wp && wp.DietNotes ? esc(wp.DietNotes) : 'Follow balanced high-protein whole food nutrition and 3.5L daily hydration.'}</p>
           </div>
         </div>
       </div>

       ${pts.length ? `
         <div class="vh" style="margin-top:22px"><div><h2>My Personal Training Sessions (${pts.length})</h2></div></div>
         <div class="rows-list">
           ${pts.slice(0, 6).map((s) => listRow(
             esc(String(s.Date).slice(8, 10)),
             esc(String(s.Date).slice(5, 7) + '/' + String(s.Date).slice(2, 4)),
             esc(s.WorkoutFocus),
             `<small>${esc(s.Notes)} · ${esc(s.TrainerName)}</small>`,
             `<span>PT</span>`,
             pill(s.Status || 'COMPLETED')
           )).join('')}
         </div>` : ''}

       <div class="vh" style="margin-top:22px"><div><h2>My Attendance History (${att.length})</h2></div></div>
       ${att.length
         ? `<div tabindex="0" role="region" aria-label="My attendance history" class="table-wrapper">
              <table class="tbl">
                <thead><tr><th scope="col">Date</th><th scope="col">Check-In</th><th scope="col">Check-Out</th><th scope="col">Duration</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  ${att.slice(0, 25).map((a) => `
                    <tr>
                      <td class="mono">${esc(a.Date)}</td>
                      <td class="mono"><b>${esc(a.CheckInTime)}</b></td>
                      <td class="mono">${esc(a.CheckOutTime || 'Active')}</td>
                      <td class="mono">${a.DurationMins ? esc(a.DurationMins) + 'm' : '—'}</td>
                      <td>${pill(a.AccessStatus || 'GRANTED')}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>`
         : emptyState('No check-in visits recorded yet.')}

       <div class="vh" style="margin-top:22px"><div><h2>My Fee Receipts (${fees.length})</h2></div></div>
       ${fees.length
         ? `<div tabindex="0" role="region" aria-label="My fee receipts" class="table-wrapper">
              <table class="tbl">
                <thead><tr><th scope="col">Receipt No</th><th scope="col">Date</th><th scope="col">Plan</th><th scope="col">Amount Paid</th><th scope="col">Balance After</th><th scope="col">Reprint</th></tr></thead>
                <tbody>
                  ${fees.map((f) => `
                    <tr>
                      <td class="mono"><strong>${esc(f.ReceiptNo)}</strong></td>
                      <td class="mono">${esc(f.Date)}</td>
                      <td>${esc(f.PlanName)}</td>
                      <td class="mono"><strong>${cur(f.AmountPaid)}</strong></td>
                      <td class="mono">${Number(f.BalanceAfter) > 0 ? cur(f.BalanceAfter) : pill('PAID')}</td>
                      <td><button type="button" class="btn sm soft" data-act="receipt" data-id="${esc(f.ReceiptNo)}">🖨 Reprint</button></td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>`
         : emptyState('No fee receipts found.')}`;

    $('#my-print-btn').onclick = () => printMemberPass(m);

    $$('[data-chk-idx]', el).forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.chkIdx);
        if (doneIndices.has(idx)) doneIndices.delete(idx);
        else doneIndices.add(idx);
        Storage.set(chkStorageKey, Array.from(doneIndices));
        if (doneIndices.size === splitItems.length) {
          toast('🏆 100% of your training blocks completed for today!');
        }
        renderMemberPortal();
      };
    });
  }

  /* ==========================================================================
     14. VIEW 7: AI COACH & ATHLETE FITNESS LAB
     ========================================================================== */

  function renderWeightSparklineSVG(logs, targetWeight) {
    const pts = logs.filter((l) => Number(l.WeightKg) > 0);
    if (!pts.length) {
      return emptyState('Log at least 1 body weight entry to visualize your trend curve.');
    }
    const vals = pts.map((p) => Number(p.WeightKg));
    if (targetWeight) vals.push(Number(targetWeight));
    const minW = Math.floor(Math.min(...vals) - 2);
    const maxW = Math.ceil(Math.max(...vals) + 2);
    const span = Math.max(1, maxW - minW);
    const W = 520;
    const H = 165;
    const padX = 36;
    const padY = 24;

    const coord = (val, idx) => {
      const x = pts.length === 1 ? W / 2 : padX + (idx / (pts.length - 1)) * (W - padX * 2);
      const y = H - padY - ((val - minW) / span) * (H - padY * 2);
      return [Math.round(x), Math.round(y)];
    };

    const coords = pts.map((p, idx) => coord(Number(p.WeightKg), idx));
    const linePath = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ');
    const areaPath = coords.length > 1
      ? `${linePath} L${coords[coords.length - 1][0]},${H - padY} L${coords[0][0]},${H - padY} Z`
      : '';

    let targetLineHtml = '';
    if (targetWeight && Number(targetWeight) > 0) {
      const ty = Math.round(H - padY - ((Number(targetWeight) - minW) / span) * (H - padY * 2));
      targetLineHtml = `
        <line x1="${padX}" y1="${ty}" x2="${W - padX}" y2="${ty}" stroke="#0d9468" stroke-width="1.5" stroke-dasharray="5,4"/>
        <text x="${W - padX}" y="${ty - 5}" text-anchor="end" style="fill:#0d9468;font-size:10px;font-weight:700">Goal ${esc(targetWeight)}kg</text>`;
    }

    return `
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="165" role="img" aria-label="Body weight trend chart">
        <defs>
          <linearGradient id="weightAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="rgba(17, 19, 23, 0.14)"/>
            <stop offset="100%" stop-color="rgba(17, 19, 23, 0.0)"/>
          </linearGradient>
        </defs>
        ${areaPath ? `<path d="${areaPath}" fill="url(#weightAreaGrad)"/>` : ''}
        ${targetLineHtml}
        ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="#111317" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${coords.map(([x, y], idx) => `
          <g>
            <circle cx="${x}" cy="${y}" r="4.5" fill="#ffffff" stroke="#111317" stroke-width="2.2"/>
            <text x="${x}" y="${y - 9}" text-anchor="middle" style="fill:#111317;font-size:10.5px;font-weight:600;font-family:var(--font-mono)">${esc(pts[idx].WeightKg)}kg</text>
            <text x="${x}" y="${H - 6}" text-anchor="middle" style="fill:#7c818d;font-size:9.5px">${esc(String(pts[idx].Date).slice(5))}</text>
          </g>`).join('')}
      </svg>`;
  }

  function render12WeekHeatmapHTML(activityDatesMap) {
    const now = new Date();
    const dowMon = (now.getDay() + 6) % 7; // 0 = Mon .. 6 = Sun
    const endOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (6 - dowMon), 12, 0, 0);
    const endIso = endOfWeek.getFullYear() + '-' +
      String(endOfWeek.getMonth() + 1).padStart(2, '0') + '-' +
      String(endOfWeek.getDate()).padStart(2, '0');
    const todayIso = todayStr();

    const cells = [];
    let windowActive = 0;
    let bestStreak = 0;
    let curStreak = 0;

    for (let i = 83; i >= 0; i--) {
      const d = addDays(endIso, -i);
      const isFuture = d > todayIso;
      const count = isFuture ? 0 : (activityDatesMap.get(d) || 0);
      if (!isFuture) {
        if (count > 0) {
          windowActive++;
          curStreak++;
          if (curStreak > bestStreak) bestStreak = curStreak;
        } else {
          curStreak = 0;
        }
      }
      const lv = count >= 3 ? 'lv-3' : count === 2 ? 'lv-2' : count === 1 ? 'lv-1' : '';
      const label = isFuture ? `${d}: Upcoming` : `${d}: ${count ? count + ' activity event(s)' : 'Rest day'}`;
      cells.push(`<span class="hm-cell ${lv}" title="${esc(label)}"></span>`);
    }

    const consistencyPct = Math.min(100, Math.round((windowActive / 84) * 100));

    return `
      <article class="lab-panel-card">
        <div class="lab-panel-head">
          <div>
            <strong>12-Week Biometric Consistency Matrix</strong>
            <small>Past 84 days of check-ins, PT sessions &amp; progress logs</small>
          </div>
          <div class="hm-legend" aria-label="Activity intensity legend">
            <span>Rest</span>
            <span class="hm-dot"></span>
            <span class="hm-dot lv-1"></span>
            <span class="hm-dot lv-2"></span>
            <span class="hm-dot lv-3"></span>
            <span>Peak</span>
          </div>
        </div>
        <div class="heatmap-stage">
          <div class="heatmap-weekdays" aria-hidden="true">
            <span>Mon</span>
            <span></span>
            <span>Wed</span>
            <span></span>
            <span>Fri</span>
            <span></span>
            <span>Sun</span>
          </div>
          <div class="heatmap-grid">${cells.join('')}</div>
        </div>
        <div class="lab-panel-foot">
          <div class="lab-foot-stat"><small>Active Days (12w)</small><strong>${windowActive} / 84d</strong></div>
          <div class="lab-foot-stat"><small>84d Cadence</small><strong>${consistencyPct}%</strong></div>
          <div class="lab-foot-stat"><small>Best Streak</small><strong>${bestStreak} day${bestStreak === 1 ? '' : 's'}</strong></div>
        </div>
      </article>`;
  }

  function renderProgressLab() {
    const el = $('#v-progress');
    const isMember = S.user.role === 'MEMBER';

    let targetMember = null;
    if (isMember) {
      targetMember = D.member;
    } else {
      const pool = D.members || [];
      if (!S.labMember || !pool.some((m) => m.MemberID === S.labMember)) {
        S.labMember = pool[0] ? pool[0].MemberID : '';
      }
      targetMember = findMember(S.labMember) || pool[0] || null;
    }

    if (!targetMember) {
      el.innerHTML = viewHeader('AI Coach & Fitness Lab') + emptyState('No member profile available.');
      return;
    }

    const logs = getLogsForMember(targetMember.MemberID);
    const wp = (D.workouts || []).find((w) => w.MemberID === targetMember.MemberID) || {};
    const memberAtt = isMember
      ? (D.attendanceHistory || [])
      : (D.attendance || []).filter((a) => a.MemberID === targetMember.MemberID);
    const memberPt = (D.pt || []).filter((p) => p.MemberID === targetMember.MemberID);

    const actMap = new Map();
    const bump = (d, n = 1) => { if (d) actMap.set(d, (actMap.get(d) || 0) + n); };
    memberAtt.forEach((a) => bump(a.Date, 2));
    memberPt.forEach((p) => bump(p.Date, 2));
    logs.forEach((l) => bump(l.Date, 1));

    const activeDaysCount = actMap.size;
    const prLogs = logs.filter((l) => l.LiftName && Number(l.LiftWeightKg) > 0);
    const bestLift = prLogs.reduce((best, curL) => (!best || Number(curL.LiftWeightKg) > Number(best.LiftWeightKg) ? curL : best), null);
    const latestLog = logs[logs.length - 1] || null;

    const earlyBird = memberAtt.some((a) => String(a.CheckInTime || '') < '07:00');
    const hydrated = logs.some((l) => Number(l.WaterLiters || 0) >= 3);
    const zeroDueVip = targetMember.liveStatus === 'ACTIVE' && Number(targetMember.BalanceDue || 0) === 0;

    const achievements = [
      { ic: '⚡', title: 'First Ignition', desc: 'Completed first verified check-in', ok: memberAtt.length >= 1 || activeDaysCount >= 1 },
      { ic: '🔥', title: 'Iron Consistency', desc: '4+ active training/logged days', ok: activeDaysCount >= 4 },
      { ic: '🌅', title: '6 AM Early Bird', desc: 'Checked into the gym before 7:00 AM', ok: earlyBird },
      { ic: '🏋️', title: 'PR Crusher', desc: bestLift ? `${bestLift.LiftName}: ${bestLift.LiftWeightKg} kg` : 'Log a strength Personal Record', ok: Boolean(bestLift) },
      { ic: '💧', title: 'Hydration Pro', desc: 'Logged 3.0L+ daily water intake', ok: hydrated },
      { ic: '💎', title: 'All-Clear VIP', desc: 'Active plan with zero pending dues', ok: zeroDueVip }
    ];

    const selectorTool = !isMember
      ? `<select id="lab-member-sel" class="pill-select" aria-label="Select athlete">
           ${(D.members || []).map((x) => `<option value="${esc(x.MemberID)}" ${x.MemberID === targetMember.MemberID ? 'selected' : ''}>${esc(x.FullName)} (${esc(x.MemberID)})</option>`).join('')}
         </select>`
      : '';

    const circ = 2 * Math.PI * 34;
    const timerPct = S.timerTotal > 0 ? S.timerLeft / S.timerTotal : 0;

    const monthPrefix = todayStr().slice(0, 7);
    const monthVisits = new Set(memberAtt.filter((a) => String(a.Date || '').startsWith(monthPrefix)).map((a) => a.Date)).size;
    const goalKey = `gym_goal_${targetMember.MemberID}`;
    const monthlyGoal = Math.max(4, Number(Storage.get(goalKey, 16)));
    const goalPct = Math.min(100, Math.round((monthVisits / monthlyGoal) * 100));
    const goalCirc = 2 * Math.PI * 28;

    const hydroKey = `gym_hydro_${targetMember.MemberID}_${todayStr()}`;
    const defaultWater = latestLog && latestLog.Date === todayStr() && latestLog.WaterLiters ? Number(latestLog.WaterLiters) : 1.5;
    let waterToday = Number(Storage.get(hydroKey, defaultWater));
    const waterGoalL = 3.5;
    const waterPct = Math.min(100, Math.round((waterToday / waterGoalL) * 100));

    const prByLift = new Map();
    prLogs.forEach((l) => {
      const name = String(l.LiftName).trim();
      const wt = Number(l.LiftWeightKg || 0);
      if (!name || wt <= 0) return;
      const prev = prByLift.get(name) || { best: 0, first: wt, date: l.Date };
      if (wt >= prev.best) {
        prev.best = wt;
        prev.date = l.Date;
      }
      prByLift.set(name, prev);
    });
    const prEntries = Array.from(prByLift.entries());

    const weightLogs = logs.filter((l) => Number(l.WeightKg) > 0);
    const firstW = weightLogs.length ? Number(weightLogs[0].WeightKg) : null;
    const lastW = weightLogs.length ? Number(weightLogs[weightLogs.length - 1].WeightKg) : null;
    const netWDelta = firstW != null && lastW != null && weightLogs.length > 1
      ? `${lastW - firstW > 0 ? '+' : ''}${(lastW - firstW).toFixed(1)} kg`
      : 'Baseline';

    el.innerHTML =
      viewHeader(
        '✦ AI Coach & Athlete Biometric Lab',
        `Body composition curve, strength PRs, hydration, 12-week consistency & calculators for ${targetMember.FullName}`,
        `${selectorTool}
         <button type="button" class="btn soft" id="btn-share-lab">📋 Copy Summary</button>
         <button type="button" class="btn" data-act="logprogress" data-id="${esc(targetMember.MemberID)}">＋ Log Body &amp; PR</button>`
      ) +
      `<div class="kpis">
         <div class="kpi"><small>Current Weight</small><b>${latestLog && latestLog.WeightKg ? esc(latestLog.WeightKg) + ' kg' : '—'}</b></div>
         <div class="kpi"><small>Target Weight</small><b>${wp.TargetWeight ? esc(wp.TargetWeight) + ' kg' : 'Set Goal'}</b></div>
         <div class="kpi"><small>Top Logged PR</small><b>${bestLift ? esc(bestLift.LiftWeightKg + ' kg') : '—'}</b></div>
         <div class="kpi"><small>Active Days (84d)</small><b>${activeDaysCount}</b></div>
         <div class="kpi"><small>Badges Unlocked</small><b>${achievements.filter((a) => a.ok).length} / ${achievements.length}</b></div>
       </div>

       <div class="lab-grid-2">
         <div class="lab-box">
           <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
             <div style="display:flex;align-items:center;gap:14px">
               <svg width="68" height="68" viewBox="0 0 68 68" aria-hidden="true">
                 <circle cx="34" cy="34" r="28" fill="none" stroke="#e4e7ee" stroke-width="5.5"/>
                 <circle cx="34" cy="34" r="28" fill="none" stroke="#111317" stroke-width="5.5" stroke-linecap="round"
                   transform="rotate(-90 34 34)" stroke-dasharray="${goalCirc}" stroke-dashoffset="${goalCirc * (1 - goalPct / 100)}"/>
                 <text x="34" y="38" text-anchor="middle" style="font-size:12px;font-weight:700;fill:#111317;font-family:var(--font-mono)">${goalPct}%</text>
               </svg>
               <div>
                 <strong style="font-size:14px;font-weight:600">Monthly Consistency Goal</strong>
                 <p class="mute" style="margin-top:3px"><b class="mono" style="color:var(--ink)">${monthVisits}</b> of <b class="mono" style="color:var(--ink)">${monthlyGoal}</b> sessions this month</p>
               </div>
             </div>
             <button type="button" class="btn sm soft" id="btn-edit-goal">Set Target</button>
           </div>
         </div>

         <div class="lab-box">
           <div>
             <strong style="font-size:14px;font-weight:600">💧 Daily Hydration Tracker (${todayStr()})</strong>
             <small class="mute" style="display:block">Goal: ${waterGoalL}L · Today: <b class="mono" style="color:var(--ink)" id="hydro-val">${waterToday.toFixed(2)} L</b> (${waterPct}%)</small>
           </div>
           <div class="hydration-track"><div class="hydration-fill" id="hydro-fill" style="width:${waterPct}%"></div></div>
           <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
             <button type="button" class="btn sm ghost" data-hydro="0.25">+ 250ml Cup</button>
             <button type="button" class="btn sm" data-hydro="0.5">+ 500ml Bottle</button>
             <button type="button" class="btn sm soft" data-hydro="-0.25">- 250ml</button>
           </div>
         </div>
       </div>

       <div class="lab-analytics-split">
         <article class="lab-panel-card">
           <div class="lab-panel-head">
             <div>
               <strong>Body Weight Progression Curve</strong>
               <small>Tracked against coach target weight</small>
             </div>
             <button type="button" class="btn sm ghost" data-act="logprogress" data-id="${esc(targetMember.MemberID)}">+ Add Check-In Entry</button>
           </div>
           <div class="lab-chart-stage">
             ${renderWeightSparklineSVG(logs, wp.TargetWeight)}
           </div>
           <div class="lab-panel-foot">
             <div class="lab-foot-stat"><small>Baseline</small><strong>${firstW != null ? esc(firstW + ' kg') : '—'}</strong></div>
             <div class="lab-foot-stat"><small>Latest</small><strong>${lastW != null ? esc(lastW + ' kg') : '—'}</strong></div>
             <div class="lab-foot-stat"><small>Net Change</small><strong>${esc(netWDelta)}</strong></div>
           </div>
         </article>

         ${render12WeekHeatmapHTML(actMap)}
       </div>

       ${prEntries.length ? `
         <div class="vh"><div><h2>Personal Record (PR) Trophy Board</h2><small>Peak lifts logged by ${esc(targetMember.FullName)}</small></div></div>
         <div class="pr-grid">
           ${prEntries.map(([lift, info]) => {
             const delta = Math.round((info.best - info.first) * 10) / 10;
             return `
               <div class="pr-card">
                 <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                   <span style="font-size:12px;font-weight:600;color:var(--mute)">${esc(lift)}</span>
                   ${delta > 0 ? `<span class="st ACTIVE">+${delta}kg</span>` : `<span class="st INSIDE">PR</span>`}
                 </div>
                 <div style="font-size:26px;font-weight:300;letter-spacing:-0.03em;margin-top:6px">${esc(info.best)} kg</div>
                 <small class="mute">Peak on ${esc(info.date)}</small>
               </div>`;
           }).join('')}
         </div>` : ''}

       <div class="vh"><div><h2>Self-Service Training Utilities</h2><small>Interval rest timer, 1-Rep Max strength estimator &amp; daily macro calculator</small></div></div>
       <div class="lab-bento">

         <div class="lab-box">
           <div>
             <strong style="font-size:14px;font-weight:600">⏱ Interval &amp; Set Rest Timer</strong>
             <small class="mute" style="display:block">Runs live in header with Web Audio chime</small>
             <div class="timer-ring-wrap">
               <svg width="80" height="80" viewBox="0 0 80 80" aria-hidden="true">
                 <circle cx="40" cy="40" r="34" fill="none" stroke="#e4e7ee" stroke-width="5.5"/>
                 <circle id="lab-timer-ring" cx="40" cy="40" r="34" fill="none" stroke="#111317" stroke-width="5.5" stroke-linecap="round"
                   transform="rotate(-90 40 40)" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - timerPct)}"/>
               </svg>
               <div>
                 <div class="timer-readout" id="lab-timer-readout">${formatMMSS(S.timerLeft)}</div>
                 <small class="mute">Preset: ${S.timerTotal}s rest</small>
               </div>
             </div>
             <div class="preset-pills" id="timer-presets">
               ${[30, 60, 90, 120, 180].map((sec) => `<button type="button" data-sec="${sec}" class="${S.timerTotal === sec ? 'on' : ''}">${sec}s</button>`).join('')}
             </div>
           </div>
           <div style="display:flex;gap:7px">
             <button type="button" class="btn sm" id="lab-timer-toggle" style="flex:1">${S.timerRunning ? '⏸ Pause' : '▶ Start Rest'}</button>
             <button type="button" class="btn sm soft" id="lab-timer-plus">+15s</button>
             <button type="button" class="btn sm soft" id="lab-timer-reset">Reset</button>
           </div>
         </div>

         <div class="lab-box">
           <div>
             <strong style="font-size:14px;font-weight:600">🏋️ 1-Rep Max (1RM) Estimator</strong>
             <small class="mute" style="display:block">Calculate max strength &amp; working set loads</small>
             <div class="grid2" style="margin-top:12px">
               <div class="field" style="margin-bottom:6px">
                 <label for="c-lift-w">Lift Weight (kg)</label>
                 <input id="c-lift-w" type="number" min="5" max="500" step="2.5" value="${S.calcLiftW}">
               </div>
               <div class="field" style="margin-bottom:6px">
                 <label for="c-lift-r">Reps Performed</label>
                 <input id="c-lift-r" type="number" min="1" max="15" value="${S.calcLiftR}">
               </div>
             </div>
           </div>
           <div id="c-1rm-out" style="background:var(--surface-white);border:1px solid var(--border);border-radius:14px;padding:11px 13px;margin-top:8px"></div>
         </div>

         <div class="lab-box">
           <div>
             <strong style="font-size:14px;font-weight:600">🥗 BMI &amp; Daily Macro Calculator</strong>
             <small class="mute" style="display:block">Personalized calorie &amp; protein targets</small>
             <div class="grid2" style="margin-top:12px">
               <div class="field" style="margin-bottom:6px">
                 <label for="c-ht">Height (cm)</label>
                 <input id="c-ht" type="number" min="120" max="230" value="${S.calcHeight}">
               </div>
               <div class="field" style="margin-bottom:6px">
                 <label for="c-wt">Weight (kg)</label>
                 <input id="c-wt" type="number" min="35" max="220" step="0.5" value="${latestLog && latestLog.WeightKg ? latestLog.WeightKg : S.calcWeight}">
               </div>
             </div>
             <div class="field" style="margin-bottom:6px">
               <label for="c-act">Training Frequency</label>
               <select id="c-act">
                 <option value="1.375" ${S.calcMult === 1.375 ? 'selected' : ''}>Light (2–3 workouts/week)</option>
                 <option value="1.55" ${S.calcMult === 1.55 ? 'selected' : ''}>Moderate (4–5 workouts/week)</option>
                 <option value="1.725" ${S.calcMult === 1.725 ? 'selected' : ''}>Intense (6+ workouts/week)</option>
               </select>
             </div>
           </div>
           <div id="c-macro-out" style="background:var(--surface-white);border:1px solid var(--border);border-radius:14px;padding:11px 13px;margin-top:6px"></div>
         </div>

       </div>

       <div class="vh"><div><h2>Athlete Milestone Badges</h2><small>Unlocked automatically from attendance, PRs, and hydration logs</small></div></div>
       <div class="badge-grid">
         ${achievements.map((a) => `
           <div class="ach-card ${a.ok ? 'unlocked' : 'locked'}">
             <div class="ach-ic">${a.ic}</div>
             <div>
               <strong>${esc(a.title)}</strong>
               <small>${esc(a.desc)}</small>
             </div>
           </div>`).join('')}
       </div>

       <div class="vh">
         <div><h2>Personal Body &amp; Strength PR Journal (${logs.length})</h2><small>Chronological self-service check-in records</small></div>
       </div>
       <div class="rows-list">
         ${logs.length
           ? logs.slice().reverse().map((l, idx) =>
               listRow(
                 esc(l.WeightKg ? l.WeightKg + 'kg' : 'PR'),
                 esc(String(l.Date).slice(5)),
                 l.LiftName && l.LiftWeightKg ? `${esc(l.LiftName)} — ${esc(l.LiftWeightKg)} kg` : 'Body Metrics & Wellness Check-In',
                 `<small>${l.BodyFatPct ? `Body Fat: ${esc(l.BodyFatPct)}% · ` : ''}${l.WaterLiters ? `Water: ${esc(l.WaterLiters)}L · ` : ''}Energy: ${'⚡'.repeat(Math.min(5, Math.max(1, Number(l.EnergyScore || 4))))} ${l.Notes ? '· ' + esc(l.Notes) : ''}</small>`,
                 `<span>${esc(l.Date)}</span>`,
                 pill('COMPLETED'),
                 idx === 0
               )
             ).join('')
           : emptyState('No body weight or strength PR logs recorded yet. Click "+ Log Body & PR" to start!')}
       </div>`;

    const labSel = $('#lab-member-sel');
    if (labSel) {
      labSel.onchange = (e) => { S.labMember = e.target.value; renderProgressLab(); };
    }

    const editGoalBtn = $('#btn-edit-goal');
    if (editGoalBtn) {
      editGoalBtn.onclick = () => {
        const nextGoal = window.prompt('Set your monthly gym attendance target (sessions per month):', String(monthlyGoal));
        if (!nextGoal) return;
        const parsed = Math.min(31, Math.max(4, Number(nextGoal) || 16));
        Storage.set(goalKey, parsed);
        toast(`Monthly target updated to ${parsed} sessions.`);
        renderProgressLab();
      };
    }

    $$('[data-hydro]', el).forEach((btn) => {
      btn.onclick = () => {
        waterToday = Math.min(8, Math.max(0, Math.round((waterToday + Number(btn.dataset.hydro)) * 100) / 100));
        Storage.set(hydroKey, waterToday);
        const pct = Math.min(100, Math.round((waterToday / waterGoalL) * 100));
        $('#hydro-val').textContent = `${waterToday.toFixed(2)} L`;
        $('#hydro-fill').style.width = `${pct}%`;
        if (waterToday >= waterGoalL) toast('💧 Daily 3.5L hydration target reached!');
      };
    });

    const shareBtn = $('#btn-share-lab');
    if (shareBtn) {
      shareBtn.onclick = async () => {
        const summary = [
          `⚡ ${gymName()} — Athlete Summary (${targetMember.FullName} | ${targetMember.MemberID})`,
          `• Monthly Visits: ${monthVisits}/${monthlyGoal} (${goalPct}%)`,
          `• Current Weight: ${latestLog && latestLog.WeightKg ? latestLog.WeightKg + ' kg' : '—'} (Goal: ${wp.TargetWeight || '—'} kg)`,
          `• Top Lift PR: ${bestLift ? bestLift.LiftName + ' ' + bestLift.LiftWeightKg + ' kg' : '—'}`,
          `• Hydration Today: ${waterToday.toFixed(2)} L`,
          `• Badges Unlocked: ${achievements.filter((a) => a.ok).length}/${achievements.length}`
        ].join('\n');
        try {
          await navigator.clipboard.writeText(summary);
          toast('Progress summary copied to clipboard!');
        } catch (err) {
          toast('Summary ready — clipboard access blocked by browser.', 'err');
        }
      };
    }

    $$('#timer-presets button').forEach((b) => {
      b.onclick = () => startRestTimer(Number(b.dataset.sec));
    });
    $('#lab-timer-toggle').onclick = () => {
      if (S.timerRunning) {
        clearInterval(S.timerId);
        S.timerRunning = false;
        syncTimerUI();
      } else {
        startRestTimer();
      }
    };
    $('#lab-timer-plus').onclick = () => {
      S.timerTotal += 15;
      S.timerLeft += 15;
      syncTimerUI();
    };
    $('#lab-timer-reset').onclick = () => stopRestTimer(true);

    const paint1RM = () => {
      const w = Math.max(1, Number($('#c-lift-w').value || 60));
      const r = Math.min(15, Math.max(1, Number($('#c-lift-r').value || 5)));
      S.calcLiftW = w;
      S.calcLiftR = r;
      const oneRm = r === 1 ? w : Math.round(w * (36 / (37 - r)));
      $('#c-1rm-out').innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:baseline">
          <span class="mute" style="font-size:11.5px">Estimated 1-Rep Max</span>
          <strong class="mono" style="font-size:19px;color:var(--ink)">${oneRm} kg</strong>
        </div>
        <div class="mute" style="font-size:11px;margin-top:4px">
          Hypertrophy (75%): <b class="mono">${Math.round(oneRm * 0.75)}kg</b> · Strength (85%): <b class="mono">${Math.round(oneRm * 0.85)}kg</b>
        </div>`;
    };
    $('#c-lift-w').oninput = paint1RM;
    $('#c-lift-r').oninput = paint1RM;
    paint1RM();

    const paintMacros = () => {
      const ht = Math.max(100, Number($('#c-ht').value || 174));
      const wt = Math.max(30, Number($('#c-wt').value || 75));
      const mult = Number($('#c-act').value || 1.55);
      S.calcHeight = ht;
      S.calcWeight = wt;
      S.calcMult = mult;
      const bmi = (wt / Math.pow(ht / 100, 2)).toFixed(1);
      const bmiCat = bmi < 18.5 ? 'Lean' : bmi < 25 ? 'Optimal' : bmi < 30 ? 'Overweight' : 'High';
      const age = Number(targetMember.Age || 27);
      const isFemale = String(targetMember.Gender || '').toLowerCase() === 'female';
      const bmr = 10 * wt + 6.25 * ht - 5 * age + (isFemale ? -161 : 5);
      const tdee = Math.round(bmr * mult);
      const protein = Math.round(wt * 2.0);
      $('#c-macro-out').innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:baseline">
          <span class="mute" style="font-size:11.5px">BMI: <b class="mono" style="color:var(--ink)">${bmi}</b> (${bmiCat})</span>
          <strong class="mono" style="font-size:15px;color:var(--ink)">${tdee} kcal/day</strong>
        </div>
        <div class="mute" style="font-size:11px;margin-top:4px">
          Cut: <b class="mono">${tdee - 400}</b> kcal · Lean Bulk: <b class="mono">${tdee + 280}</b> kcal · Protein: <b class="mono">${protein}g</b>
        </div>`;
    };
    $('#c-ht').oninput = paintMacros;
    $('#c-wt').oninput = paintMacros;
    $('#c-act').onchange = paintMacros;
    paintMacros();
  }

  function openProgressLogModal(explicitMemberId = '') {
    const memberId = S.user.role === 'MEMBER'
      ? (D.member && D.member.MemberID)
      : (explicitMemberId || S.labMember || (D.members && D.members[0] && D.members[0].MemberID));

    const m = findMember(memberId);
    if (!m) {
      toast('No member profile selected.', 'err');
      return;
    }

    const existingLogs = getLogsForMember(m.MemberID);
    const prevW = existingLogs.length ? existingLogs[existingLogs.length - 1].WeightKg : '';
    const todayHydro = Storage.get(`gym_hydro_${m.MemberID}_${todayStr()}`, 3.2);

    openModal(
      `Log Body Metrics & Strength PR · ${m.FullName}`,
      `<input type="hidden" name="memberId" value="${esc(m.MemberID)}">
       <div class="grid2">
         ${field('date', 'Check-In Date', todayStr(), 'date', 'required')}
         ${field('weightKg', 'Body Weight (kg)', prevW, 'number', 'step="0.1" min="25" max="260" placeholder="e.g. 77.5"')}
         ${field('bodyFatPct', 'Body Fat % (optional)', '', 'number', 'step="0.1" min="3" max="60" placeholder="e.g. 16.5"')}
         ${field('waterLiters', 'Water Intake Today (L)', String(todayHydro), 'number', 'step="0.1" min="0" max="12"')}
         ${selectField('liftName', 'PR Exercise (optional)', [
           ['', '— No PR Lift Today —'],
           ['Bench Press', 'Bench Press'],
           ['Back Squat', 'Back Squat'],
           ['Deadlift', 'Deadlift'],
           ['Overhead Press', 'Overhead Press'],
           ['Weighted Pull-Up', 'Weighted Pull-Up'],
           ['Hip Thrust', 'Hip Thrust'],
           ['Leg Press', 'Leg Press']
         ], 'Bench Press')}
         ${field('liftWeightKg', 'Lift Load (kg)', '', 'number', 'step="0.5" min="0" max="600" placeholder="e.g. 85"')}
       </div>
       ${selectField('energyScore', 'Training Energy & Recovery Feel', [
         ['5', '⚡⚡⚡⚡⚡ Peak Explosiveness (5/5)'],
         ['4', '⚡⚡⚡⚡ Strong Session (4/5)'],
         ['3', '⚡⚡⚡ Steady Baseline (3/5)'],
         ['2', '⚡⚡ Fatigued / High Soreness (2/5)'],
         ['1', '⚡ Deload / Recovery Needed (1/5)']
       ], '5')}
       ${field('notes', 'Training & Recovery Notes', '', 'text', 'placeholder="e.g. Hit 5 clean reps, felt strong on lockouts"')}`,
      async (form) => {
        if (!form.weightKg && !form.liftWeightKg) {
          throw new Error('Enter at least your Body Weight or a PR Lift Weight.');
        }

        const localEntry = {
          LogID: 'LOCAL-' + Date.now(),
          Date: form.date || todayStr(),
          MemberID: m.MemberID,
          WeightKg: form.weightKg || '',
          BodyFatPct: form.bodyFatPct || '',
          LiftName: form.liftWeightKg ? form.liftName : '',
          LiftWeightKg: form.liftWeightKg || '',
          WaterLiters: form.waterLiters || '',
          EnergyScore: form.energyScore || '4',
          Notes: form.notes || ''
        };

        const localKey = 'gym_local_logs_' + m.MemberID;
        const savedLocal = Storage.get(localKey, []);
        savedLocal.push(localEntry);
        Storage.set(localKey, savedLocal);

        closeModal();
        if (S.view !== 'progress') navigateTo('progress');
        else renderProgressLab();

        if (String(S.token).startsWith('LOCAL_')) {
          toast('Progress & PR logged!');
          return;
        }

        try {
          const res = await apiCall('save_member_log', { ...form, includeBootstrap: true }, { noQueue: true });
          Storage.set(localKey, savedLocal.filter((x) => x.LogID !== localEntry.LogID));
          toast('Progress & PR synced to Google Sheets!');
          await hydrateOrRefresh(res);
        } catch (err) {
          toast('Progress saved locally on this device!');
        }
      },
      'Save Progress Entry'
    );
  }

  /* ==========================================================================
     15. VIEW 8 & 9: USERS/RBAC/AUDIT & GYM SETTINGS (ADMIN ONLY)
     ========================================================================== */

  async function renderUsersAndAudit() {
    const el = $('#v-users');
    if (S.users.length) {
      paintUsersAndAuditContent();
    } else {
      el.innerHTML = viewHeader('History, Team & RBAC Access', 'Fetching staff roles and security audit trail…') + emptyState('Loading accounts…');
    }

    try {
      const res = await apiCall('get_users', {}, { noQueue: true });
      S.users = res.users || [];
      S.logs = res.logs || [];
    } catch (err) {
      toast(err.message, 'err');
    }
    if (S.view === 'users') paintUsersAndAuditContent();
  }

  function paintUsersAndAuditContent() {
    const el = $('#v-users');
    const staffOnly = S.users.filter((u) => u.Role === 'TRAINER' || u.Role === 'RECEPTIONIST' || u.Role === 'ADMIN');
    const shownUsers = S.userTab === 'STAFF' ? staffOnly : S.users;

    el.innerHTML =
      viewHeader(
        'Team, Trainers & RBAC Access Control',
        'Manage staff shifts, trainer specializations, PIN credentials, and member portal bindings',
        `<div class="seg" id="u-seg">
           <button type="button" data-ut="USERS" class="${S.userTab === 'USERS' ? 'on' : ''}">All Accounts (${S.users.length})</button>
           <button type="button" data-ut="STAFF" class="${S.userTab === 'STAFF' ? 'on' : ''}">Trainers &amp; Staff (${staffOnly.length})</button>
         </div>
         <button type="button" class="btn" data-act="user">＋ Add User / Staff</button>`
      ) +
      `<div class="rows-list" style="margin-bottom:24px">
         ${shownUsers.map((u) =>
           listRow(
             esc(String(u.UserID).replace('USR-', '#')),
             'USER',
             `${esc(u.FullName)} <span class="role ${esc(u.Role)}" style="margin-left:6px">${esc(u.Role)}</span>`,
             `<small>@${esc(u.Username)} · PIN: <span class="mono">${esc(u.PIN)}</span> ${u.Specialization ? '· ' + esc(u.Specialization) : ''} ${u.ShiftTiming ? '· Shift: ' + esc(u.ShiftTiming) : ''} ${u.LinkedMemberID ? '· Linked: <b class="mono">' + esc(u.LinkedMemberID) + '</b>' : ''}</small>`,
             `<span class="mute">Last Login:<br><span class="mono">${esc(u.LastLogin ? u.LastLogin.slice(0, 16).replace('T', ' ') : 'Never')}</span></span>`,
             `${pill(u.Status === 'ACTIVE' ? 'ACTIVE' : 'EXPIRED')}
              <button type="button" class="btn sm soft" data-act="user" data-id="${esc(u.UserID)}">Edit Role / PIN</button>`
           )
         ).join('')}
       </div>` +
      viewHeader('Security Audit History', 'Latest 50 authenticated actions across all roles') +
      (S.logs.length
        ? `<div tabindex="0" role="region" aria-label="Security audit logs" class="table-wrapper">
             <table class="tbl">
               <thead><tr><th scope="col">Timestamp</th><th scope="col">User</th><th scope="col">Role</th><th scope="col">Action</th><th scope="col">Details</th></tr></thead>
               <tbody>
                 ${S.logs.map((l) => `
                   <tr>
                     <td class="mono" style="white-space:nowrap">${esc(String(l.Timestamp).slice(0, 19).replace('T', ' '))}</td>
                     <td><strong>@${esc(l.Username)}</strong></td>
                     <td><span class="role ${esc(l.Role)}">${esc(l.Role)}</span></td>
                     <td class="mono"><b>${esc(l.Action)}</b></td>
                     <td>${esc(l.Details)}</td>
                   </tr>`).join('')}
               </tbody>
             </table>
           </div>`
        : emptyState('No audit log events recorded yet.'));

    $$('#u-seg button').forEach((b) => {
      b.onclick = () => { S.userTab = b.dataset.ut; paintUsersAndAuditContent(); };
    });
  }

  function openUserModal(userId = '') {
    const u = S.users.find((x) => x.UserID === userId) || {};
    const memberOpts = [['', '— None (Staff Account) —']].concat(
      (D.members || []).map((m) => [m.MemberID, `${m.MemberID} — ${m.FullName}`])
    );

    openModal(
      userId ? `Edit User Account · ${u.UserID}` : 'Create Staff / Member Portal User',
      `<input type="hidden" name="userId" value="${esc(userId)}">
       <div class="grid2">
         ${field('fullName', 'Full Name', u.FullName || '', 'text', 'required placeholder="e.g. Coach Meera Kulkarni"')}
         ${field('username', 'Login Username', u.Username || '', 'text', 'required autocapitalize="none"')}
         ${selectField('role', 'RBAC Role', ['ADMIN', 'RECEPTIONIST', 'TRAINER', 'MEMBER'], u.Role || 'TRAINER')}
         ${selectField('status', 'Account Status', ['ACTIVE', 'INACTIVE'], u.Status || 'ACTIVE')}
         ${selectField('linkedMemberId', 'Linked Member ID (for MEMBER role)', memberOpts, u.LinkedMemberID || '')}
         ${field('pin', userId ? 'New PIN / Password (leave blank to keep)' : 'Security PIN or Password', '', 'password', `minlength="4" ${userId ? '' : 'required'}`)}
         ${field('specialization', 'Specialization / Department', u.Specialization || '', 'text', 'placeholder="e.g. Strength & Conditioning"')}
         ${field('shiftTiming', 'Shift Timing', u.ShiftTiming || '', 'text', 'placeholder="06:00 AM - 02:00 PM"')}
       </div>`,
      async (form) => {
        const res = await apiCall('save_user', { ...form, includeBootstrap: true }, { noQueue: true });
        closeModal();
        toast('User account & RBAC permissions saved.');
        await hydrateOrRefresh(res);
        await renderUsersAndAudit();
      },
      'Save User Account'
    );
  }

  function renderSettings() {
    const el = $('#v-settings');
    const s = D.settings || {};

    el.innerHTML =
      viewHeader('Gym Profile & Receipt Branding', 'Displayed across workspace header, 80mm thermal fee receipts, and printed QR passes') +
      `<form id="settings-form">
         <div class="grid2">
           ${field('gym_name', 'Gym Name', s.gym_name || 'IronPulse Fitness Club', 'text', 'required')}
           ${field('tagline', 'Receipt Tagline / Motto', s.tagline || 'Train Hard. Track Smart.')}
           ${selectField('currency', 'Currency', ['INR', 'USD', 'EUR'], s.currency || 'INR')}
           ${field('expiry_alert_days', 'Expiring Soon Alert Window (Days)', s.expiry_alert_days || '7', 'number', 'min="1" max="60" required')}
           ${field('address', 'Gym Address (shown on 80mm receipt)', s.address || '')}
           ${field('phone', 'Official Contact Number', s.phone || '')}
         </div>
         <button type="submit" class="btn">Save Gym Settings</button>
       </form>

       <hr style="border:0;border-top:1px solid var(--border);margin:24px 0">

       ${viewHeader('Apps Script API Endpoint & Database Setup', 'Verify all Google Sheets tables and seed demo records into any empty sheets')}
       <div class="grid2" style="align-items:end">
         <div class="field" style="margin-bottom:0">
           <label for="set-api-url">Connected Google Apps Script Web App URL</label>
           <input id="set-api-url" type="url" value="${esc(S.url)}">
         </div>
         <div class="acts" style="justify-content:flex-start">
           <button type="button" class="btn soft" id="btn-upd-url">Update URL</button>
           <button type="button" class="btn ghost" id="btn-run-setup">⚙ Verify / Initialize Sheets DB</button>
         </div>
       </div>`;

    $('#settings-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const settingsObj = Object.fromEntries(new FormData(e.target).entries());
        const res = await apiCall('update_settings', { settings: settingsObj, includeBootstrap: true }, { noQueue: true });
        toast('Gym profile settings updated.');
        await hydrateOrRefresh(res);
      } catch (err) {
        toast(err.message, 'err');
      }
    };

    $('#btn-upd-url').onclick = () => {
      const nextUrl = $('#set-api-url').value.trim();
      S.url = nextUrl;
      Storage.set('gym_url', S.url);
      $('#api-url').value = S.url;
      updateApiBadge();
      toast('Apps Script Web App URL updated.');
    };

    $('#btn-run-setup').onclick = async () => {
      try {
        const res = await apiCall('setup', {}, { noQueue: true });
        toast(res.message || 'Database verified!');
        await refreshBootstrap(true);
      } catch (err) {
        toast(err.message, 'err');
      }
    };
  }

  /* ==========================================================================
     16. OPTIMISTIC ACTIONS, GLOBAL DELEGATION & KEYBOARD SHORTCUTS
     ========================================================================== */

  const ACTION_ROLES = {
    admit: ['ADMIN', 'RECEPTIONIST'],
    renew: ['ADMIN', 'RECEPTIONIST'],
    editm: ['ADMIN', 'RECEPTIONIST'],
    archive: ['ADMIN'],
    checkin: ['ADMIN', 'RECEPTIONIST'],
    checkout: ['ADMIN', 'RECEPTIONIST'],
    collect: ['ADMIN', 'RECEPTIONIST'],
    plan: ['ADMIN'],
    workout: ['ADMIN', 'TRAINER'],
    ptlog: ['ADMIN', 'TRAINER'],
    openpt: ['ADMIN', 'TRAINER'],
    openlab: ['ADMIN', 'TRAINER', 'MEMBER'],
    logprogress: ['ADMIN', 'TRAINER', 'MEMBER'],
    scan: ['ADMIN', 'RECEPTIONIST', 'TRAINER'],
    pass: ['ADMIN', 'RECEPTIONIST', 'TRAINER', 'MEMBER'],
    receipt: ['ADMIN', 'RECEPTIONIST', 'MEMBER'],
    user: ['ADMIN']
  };

  function assertRoleForAction(actName) {
    const allowed = ACTION_ROLES[actName];
    if (allowed && (!S.user || !allowed.includes(S.user.role))) {
      throw new Error(`Your role (${S.user ? S.user.role : 'GUEST'}) cannot perform "${actName}".`);
    }
  }

  const ACTIONS = {
    close: () => closeModal(),
    logout: () => logout(false),
    switch: () => logout(false),
    admit: () => { assertRoleForAction('admit'); openMemberModal('new'); },
    renew: (id) => { assertRoleForAction('renew'); openMemberModal('renew', id); },
    editm: (id) => { assertRoleForAction('editm'); openMemberModal('edit', id); },
    scan: () => { assertRoleForAction('scan'); return runMemberScan($('#scan-q') ? $('#scan-q').value : ''); },
    logprogress: (id) => { assertRoleForAction('logprogress'); openProgressLogModal(id || ''); },
    openlab: (id) => {
      assertRoleForAction('openlab');
      if (id) S.labMember = id;
      navigateTo('progress');
    },

    checkin: async (id, btn) => {
      assertRoleForAction('checkin');
      const isBad = btn && btn.dataset.bad === '1';
      if (isBad && !window.confirm('This membership is EXPIRED. Grant entry with an audited OVERRIDE_EXPIRED status?')) {
        return;
      }

      if (String(S.token).startsWith('LOCAL_')) {
        const res = await apiCall('check_in', { memberId: id, allowExpiredOverride: isBad, includeBootstrap: true });
        S.scan = null;
        toast('Member checked in!');
        await hydrateOrRefresh(res);
        return;
      }

      const prevAtt = (D.attendance || []).slice();
      const prevInside = D.insideCount;
      const m = findMember(id);
      if (m) {
        const optimisticRow = {
          AttendanceID: 'OPT-' + Date.now(),
          Date: todayStr(),
          MemberID: m.MemberID,
          MemberName: m.FullName,
          PlanName: m.PlanName,
          CheckInTime: nowTimeStr(),
          CheckOutTime: '',
          DurationMins: '',
          AccessStatus: isBad ? 'OVERRIDE_EXPIRED' : 'GRANTED',
          MarkedBy: S.user.username
        };
        D.attendance = [optimisticRow, ...(D.attendance || [])];
        D.insideCount = (D.insideCount || 0) + 1;
        S.scan = null;
        rebuildMemberIndex();
        if (S.view) renderCurrentView(S.view);
      }

      try {
        const res = await apiCall('check_in', { memberId: id, allowExpiredOverride: isBad, includeBootstrap: true });
        if (!res.queued) toast('Member checked in!');
        await hydrateOrRefresh(res);
      } catch (err) {
        D.attendance = prevAtt;
        D.insideCount = prevInside;
        rebuildMemberIndex();
        if (S.view) renderCurrentView(S.view);
        throw err;
      }
    },

    checkout: async (id, btn) => {
      assertRoleForAction('checkout');
      const attId = (btn && btn.dataset.aid) || '';
      const memId = (btn && btn.dataset.mid) || id || '';
      const payload = attId ? { attendanceId: attId } : { memberId: memId };

      if (String(S.token).startsWith('LOCAL_')) {
        const res = await apiCall('check_out', { ...payload, includeBootstrap: true });
        S.scan = null;
        toast(`Checked out (${res.durationMins || 45}m session).`);
        await hydrateOrRefresh(res);
        return;
      }

      const prevAtt = (D.attendance || []).map((a) => ({ ...a }));
      const prevInside = D.insideCount;
      const outClock = nowTimeStr();
      let matched = false;
      (D.attendance || []).forEach((a) => {
        if (!a.CheckOutTime && ((attId && a.AttendanceID === attId) || (memId && a.MemberID === memId))) {
          a.CheckOutTime = outClock;
          a.DurationMins = '1';
          matched = true;
        }
      });
      if (matched) {
        D.insideCount = Math.max(0, (D.insideCount || 1) - 1);
        S.scan = null;
        rebuildMemberIndex();
        if (S.view) renderCurrentView(S.view);
      }

      try {
        const res = await apiCall('check_out', { ...payload, includeBootstrap: true });
        if (!res.queued) toast(`Checked out (${res.durationMins || 1}m session).`);
        await hydrateOrRefresh(res);
      } catch (err) {
        D.attendance = prevAtt;
        D.insideCount = prevInside;
        rebuildMemberIndex();
        if (S.view) renderCurrentView(S.view);
        throw err;
      }
    },

    pass: (id) => { assertRoleForAction('pass'); openPassModal(id); },
    archive: async (id) => {
      assertRoleForAction('archive');
      if (!window.confirm(`Archive member ${id}? Their historical receipts remain intact, and they will be hidden from active lists.`)) {
        return;
      }
      const res = await apiCall('delete_member', { memberId: id, includeBootstrap: true }, { noQueue: true });
      toast(`Member ${id} archived.`);
      await hydrateOrRefresh(res);
    },
    collect: (id) => { assertRoleForAction('collect'); openCollectFeeModal(id); },
    plan: (id) => { assertRoleForAction('plan'); openPlanModal(id); },
    receipt: (receiptNo) => {
      assertRoleForAction('receipt');
      const list = [].concat(S.fees || [], D.fees || [], D.localFees || []);
      const hit = list.find((f) => f.ReceiptNo === receiptNo);
      if (hit) openReceiptModal(hit);
    },
    workout: (id) => { assertRoleForAction('workout'); openWorkoutModal(id); },
    ptlog: (id) => { assertRoleForAction('ptlog'); openPTSessionModal(id); },
    openpt: (id) => {
      assertRoleForAction('openpt');
      S.ptMember = id;
      navigateTo('pt');
    },
    user: (id) => { assertRoleForAction('user'); openUserModal(id); }
  };

  document.addEventListener('click', async (e) => {
    // Close header popovers on outside click
    if (!e.target.closest('.hdr-pop-wrap')) {
      const alertsPop = $('#alerts-pop');
      if (alertsPop && !alertsPop.classList.contains('hide')) {
        alertsPop.classList.add('hide');
        $('#btn-alerts').setAttribute('aria-expanded', 'false');
      }
      const userPop = $('#user-menu-pop');
      if (userPop && !userPop.classList.contains('hide')) {
        userPop.classList.add('hide');
        $('#btn-user-menu').setAttribute('aria-expanded', 'false');
      }
    }

    // Auth screen switchers (Sign In <-> Sign Up <-> Forgot Password)
    const authGo = e.target.closest('[data-auth-go]');
    if (authGo) {
      e.preventDefault();
      switchAuthScreen(authGo.dataset.authGo);
      return;
    }

    // Accessible Show/Hide password toggles across all auth forms
    const pwToggle = e.target.closest('[data-toggle-pw]');
    if (pwToggle) {
      e.preventDefault();
      const targetInp = document.getElementById(pwToggle.dataset.togglePw);
      if (targetInp) {
        const reveal = targetInp.type === 'password';
        targetInp.type = reveal ? 'text' : 'password';
        pwToggle.setAttribute('aria-pressed', String(reveal));
        pwToggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
        const eyeOn = $('.ic-eye', pwToggle);
        const eyeOff = $('.ic-eye-off', pwToggle);
        if (eyeOn) eyeOn.classList.toggle('hide', reveal);
        if (eyeOff) eyeOff.classList.toggle('hide', !reveal);
      }
      return;
    }

    // Forgot Password quick demo account fill chips
    const fgFill = e.target.closest('[data-fg-fill]');
    if (fgFill) {
      e.preventDefault();
      const inp = $('#fg-identifier');
      if (inp) {
        inp.value = fgFill.dataset.fgFill;
        inp.focus();
      }
      return;
    }

    const goTrigger = e.target.closest('[data-go]');
    if (goTrigger) {
      e.preventDefault();
      const uPop = $('#user-menu-pop');
      if (uPop) uPop.classList.add('hide');
      navigateTo(goTrigger.dataset.go);
      return;
    }

    const navTrigger = e.target.closest('.nav[data-view], .m-nav[data-view]');
    if (navTrigger) {
      e.preventDefault();
      navigateTo(navTrigger.dataset.view);
      return;
    }

    const actTrigger = e.target.closest('[data-act]');
    if (!actTrigger) return;
    const fn = ACTIONS[actTrigger.dataset.act];
    if (!fn) return;

    e.preventDefault();
    try {
      await fn(actTrigger.dataset.id, actTrigger);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Fallback for <dialog closedby="any"> light-dismiss
  const modalDialog = $('#modal');
  if (modalDialog && !('closedBy' in HTMLDialogElement.prototype)) {
    const isOutsideDialog = (ev, dlg) => {
      const r = dlg.getBoundingClientRect();
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    let pressedOutside = false;
    modalDialog.addEventListener('pointerdown', (ev) => {
      pressedOutside = ev.target === modalDialog && isOutsideDialog(ev, modalDialog);
    });
    modalDialog.addEventListener('pointerup', (ev) => {
      if (pressedOutside && ev.target === modalDialog && isOutsideDialog(ev, modalDialog)) {
        modalDialog.close();
      }
      pressedOutside = false;
    });
  }

  // Top Header Buttons
  $('#btn-cmd-open').onclick = () => openCommandPalette();

  $('#btn-alerts').onclick = () => {
    const uPop = $('#user-menu-pop');
    if (uPop) {
      uPop.classList.add('hide');
      $('#btn-user-menu').setAttribute('aria-expanded', 'false');
    }
    const pop = $('#alerts-pop');
    const willShow = pop.classList.contains('hide');
    if (willShow) renderAlertsPopover();
    pop.classList.toggle('hide', !willShow);
    $('#btn-alerts').setAttribute('aria-expanded', String(willShow));
  };

  const syncNowBtn = $('#btn-sync-now');
  if (syncNowBtn) {
    syncNowBtn.onclick = async () => {
      S.feesKey = '';
      if (String(S.token).startsWith('LOCAL_')) {
        if (S.view) renderCurrentView(S.view);
        toast('Local workspace snapshot refreshed.');
        return;
      }
      await refreshBootstrap(false);
      toast('Workspace synced with Google Sheets.');
    };
  }

  const userMenuBtn = $('#btn-user-menu');
  if (userMenuBtn) {
    userMenuBtn.onclick = () => {
      $('#alerts-pop').classList.add('hide');
      $('#btn-alerts').setAttribute('aria-expanded', 'false');
      const uPop = $('#user-menu-pop');
      const willShow = uPop.classList.contains('hide');
      uPop.classList.toggle('hide', !willShow);
      userMenuBtn.setAttribute('aria-expanded', String(willShow));
    };
  }

  const popSyncBtn = $('#pop-sync-btn');
  if (popSyncBtn) {
    popSyncBtn.onclick = async () => {
      $('#user-menu-pop').classList.add('hide');
      S.feesKey = '';
      if (String(S.token).startsWith('LOCAL_')) {
        if (S.view) renderCurrentView(S.view);
        toast('Local workspace snapshot refreshed.');
        return;
      }
      await refreshBootstrap(false);
      toast('Workspace synced with Google Sheets.');
    };
  }

  // Global Keyboard Shortcuts (Ctrl+K, "/") & USB Barcode/QR Wedge
  let scannerBuffer = '';
  let lastScanKeyTime = 0;

  document.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const loginVisible = !$('#login').classList.contains('hide');
    if (loginVisible) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCommandPalette();
      return;
    }

    if (modalDialog && modalDialog.open) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

    if (e.key === '/') {
      e.preventDefault();
      openCommandPalette();
      return;
    }

    if (!hasRole('ADMIN', 'RECEPTIONIST', 'TRAINER')) return;

    const now = Date.now();
    if (now - lastScanKeyTime > 85) scannerBuffer = '';
    lastScanKeyTime = now;

    if (e.key === 'Enter') {
      if (scannerBuffer.length >= 4) {
        e.preventDefault();
        runMemberScan(scannerBuffer);
      }
      scannerBuffer = '';
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      scannerBuffer += e.key;
    }
  });

  // Wire Auth Forms, Bidirectional PIN Input/Keypad, Strength Meter & OTP Fill
  $('#form-signin').addEventListener('submit', submitLogin);
  $('#form-signup').addEventListener('submit', submitSignup);
  $('#form-forgot').addEventListener('submit', submitForgot);

  const loginPinInp = $('#l-pin');
  if (loginPinInp) {
    loginPinInp.addEventListener('input', () => {
      S.pin = loginPinInp.value;
      $('#login-err').textContent = '';
      paintPinDots();
    });
  }

  $('#l-user').addEventListener('input', () => {
    $('#login-err').textContent = '';
    $$('#role-chips button').forEach((b) => b.classList.remove('on'));
  });

  $('#pad').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.k === 'clr') S.pin = '';
    else if (btn.dataset.k === 'del') S.pin = S.pin.slice(0, -1);
    else if (btn.dataset.digit !== undefined && S.pin.length < 12) S.pin += btn.dataset.digit;
    paintPinDots();
  });

  $('#role-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    $('#l-user').value = btn.dataset.u;
    S.pin = btn.dataset.p;
    $('#l-pin').value = btn.dataset.p;
    $('#login-err').textContent = '';
    paintPinDots();
    $$('#role-chips button').forEach((b) => b.classList.toggle('on', b === btn));
  });

  // Sign Up Live Password/PIN Strength Meter
  const suPinInp = $('#su-pin');
  if (suPinInp) {
    suPinInp.addEventListener('input', () => {
      const val = suPinInp.value;
      $('#signup-err').textContent = '';
      let score = 0;
      if (val.length >= 4) score = 1;
      if (val.length >= 6) score = 2;
      if (val.length >= 8 || (val.length >= 6 && /[A-Za-z]/.test(val) && /\d/.test(val))) score = 3;
      if (val.length >= 10 && /[A-Z]/.test(val) && /\d/.test(val)) score = 4;
      const labels = ['4+ characters', 'Valid PIN', 'Good strength', 'Strong credential', 'Vault grade'];
      const meter = $('#su-strength-bars');
      const txt = $('#su-strength-txt');
      if (meter) meter.dataset.lv = String(score);
      if (txt) txt.textContent = val.length ? labels[score] : '4+ characters';
    });
  }

  const autofillOtpBtn = $('#fg-autofill-otp');
  if (autofillOtpBtn) {
    autofillOtpBtn.onclick = () => {
      if (S.recoveryDemoOtp) {
        $('#fg-otp').value = S.recoveryDemoOtp;
        $('#fg-new-pin').focus();
      }
    };
  }

  $('#save-url').onclick = () => {
    S.url = $('#api-url').value.trim();
    Storage.set('gym_url', S.url);
    updateApiBadge();
    $('#cfg').open = false;
    toast(S.url ? 'Web App URL saved.' : 'Web App URL cleared.');
  };

  $('#init-db').onclick = async () => {
    S.url = $('#api-url').value.trim();
    Storage.set('gym_url', S.url);
    updateApiBadge();
    const btn = $('#init-db');
    const oldTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Initializing…';
    try {
      const res = await apiCall('setup', {}, { noQueue: true });
      $('#login-err').textContent = '';
      $('#cfg').open = false;
      toast(res.message || 'Database initialized!');
    } catch (err) {
      $('#login-err').textContent = err.message + ' (If already initialized, sign in as admin / 1234.)';
    } finally {
      btn.disabled = false;
      btn.textContent = oldTxt;
    }
  };

  // Slide-over mobile/tablet drawer controls
  function toggleMobileDrawer(forceOpen) {
    const openState = forceOpen !== undefined ? forceOpen : !$('#sidebar').classList.contains('open');
    $('#sidebar').classList.toggle('open', openState);
    $('#backdrop').classList.toggle('open', openState);
    $('#burger').setAttribute('aria-expanded', String(openState));
  }

  function closeMobileDrawer() {
    toggleMobileDrawer(false);
  }

  $('#burger').onclick = () => toggleMobileDrawer();
  $('#backdrop').onclick = closeMobileDrawer;
  $('#drawer-close').onclick = closeMobileDrawer;
  $('#mobile-more').onclick = () => toggleMobileDrawer(true);

  window.addEventListener('online', () => {
    updateConnectionPills(true, S.lastLatency);
    flushOfflineQueue();
  });
  window.addEventListener('offline', () => updateConnectionPills(false, 0));

  function tickClock() {
    const el = $('#clock');
    if (!el) return;
    const now = new Date();
    el.textContent =
      now.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' }) +
      ' · ' +
      now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  }
  tickClock();
  setInterval(tickClock, 1000);

  /* ==========================================================================
     17. INITIALIZATION & INSTANT SWR SESSION RESTORE
     ========================================================================== */

  (async function initApp() {
    $('#api-url').value = S.url;
    if (!S.url) $('#cfg').open = true;
    rebuildMemberIndex();
    updateApiBadge();
    paintShellBranding();
    paintPinDots();
    updateConnectionPills(navigator.onLine, S.lastLatency);

    if (S.token && S.user) {
      try {
        await mountWorkspace(String(S.token).startsWith('LOCAL_'));
      } catch (e) {
        logout(true);
      }
    }
  })();
})();
