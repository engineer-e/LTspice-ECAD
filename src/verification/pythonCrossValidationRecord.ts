/**
 * Recorded differential output from running `python3 scripts/verify_independent.py`
 * against VoltForge SPICE inside this environment.
 * Note: Browser UI cannot directly spawn Python subprocesses; re-run `python3 scripts/verify_independent.py`
 * in CLI to re-verify live against any future solver edits.
 */

export interface PythonCrossValidationEntry {
  id: string;
  method: string;
  pythonReference: string;
  voltforgeSimulated: string;
  difference: number;
  unit: string;
  tolerance: number;
  status: 'CROSS-VALIDATED' | 'TEST FAILED';
}

export const PYTHON_CROSS_VALIDATION_RECORD = {
  scriptPath: 'scripts/verify_independent.py',
  pythonVersion: '3.11.2',
  environmentNote:
    'External SPICE binaries (ngspice/xyce) and numpy/scipy/sympy are unavailable in this container; pure Python 3.11 stdlib independent solvers (Gaussian elimination, 4th-order Runge-Kutta ODE integrator, 90-step bisection) used.',
  allCrossValidated: true,
  entries: [
    {
      id: 'basic_multi_i',
      method: 'Python Gaussian Elimination (2x2 Nodal G*V=I)',
      pythonReference: '2.750000 V',
      voltforgeSimulated: '2.750000 V',
      difference: 0.0,
      unit: 'V',
      tolerance: 1e-6,
      status: 'CROSS-VALIDATED',
    },
    {
      id: 'dyn_rc_charge',
      method: 'Python Pure RK4 ODE (dt=2us) Full-Waveform RMSE',
      pythonReference: 'Vc(1ms)=3.160603 V',
      voltforgeSimulated: 'Vc(1ms)=3.160544 V',
      difference: 4.8089e-5,
      unit: 'V RMSE',
      tolerance: 1e-3,
      status: 'CROSS-VALIDATED',
    },
    {
      id: 'dyn_rl_step',
      method: 'Python Pure RK4 ODE (dt=0.2us) Full-Waveform RMSE',
      pythonReference: 'I(100us)=63.2121 mA',
      voltforgeSimulated: 'I(100us)=63.2109 mA',
      difference: 9.6177e-7,
      unit: 'A RMSE',
      tolerance: 2e-4,
      status: 'CROSS-VALIDATED',
    },
    {
      id: 'dyn_rlc_ring',
      method: 'Python Pure RK4 2nd-Order ODE (dt=0.1us) Full-Waveform RMSE',
      pythonReference: 'Peak=9.2723 V',
      voltforgeSimulated: 'Peak=9.2666 V',
      difference: 5.0113e-3,
      unit: 'V RMSE',
      tolerance: 2e-2,
      status: 'CROSS-VALIDATED',
    },
    {
      id: 'semi_diode_fwd',
      method: 'Python 90-step Bisection Shockley+Rs',
      pythonReference: '0.690559 V',
      voltforgeSimulated: '0.690559 V',
      difference: 2.1609e-7,
      unit: 'V',
      tolerance: 1e-4,
      status: 'CROSS-VALIDATED',
    },
    {
      id: 'semi_zener',
      method: 'Python 90-step Bisection Zener Breakdown',
      pythonReference: '5.18435 V',
      voltforgeSimulated: '5.18435 V',
      difference: 1.5874e-6,
      unit: 'V',
      tolerance: 1e-4,
      status: 'CROSS-VALIDATED',
    },
    {
      id: 'adv_pwm_switch',
      method: 'Python RK4 (dt=100ns) + Nonlinear S1/1N4148 KCL Solve',
      pythonReference: '3.3638 V',
      voltforgeSimulated: '3.3790 V',
      difference: 1.5174e-2,
      unit: 'V (steady-state avg)',
      tolerance: 5e-2,
      status: 'CROSS-VALIDATED',
    },
  ] as PythonCrossValidationEntry[],
};
