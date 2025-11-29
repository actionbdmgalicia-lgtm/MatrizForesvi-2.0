import React, { useState, useMemo, useEffect } from 'react';
import { Plus, Settings, X, Calendar as CalendarIcon, Edit2, List, LayoutGrid, AlertCircle, Cloud, Link as LinkIcon, Loader2, CheckCircle2, Archive, RotateCcw, Trash2, CheckSquare, User, Repeat, Percent, MessageSquare, CalendarClock, CheckSquare2, PlusCircle, MinusCircle } from 'lucide-react';

// --- IMPORTACIONES DE FIREBASE ---
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';

// ⚠️ PEGA AQUÍ TUS LLAVES DE FIREBASE (Las del paso anterior) ⚠️
const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};

// Inicialización segura de Firebase
let db, auth;
try {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  auth = getAuth(app);
  signInAnonymously(auth).catch(() => {}); 
} catch (e) {
  // Funcionará offline si no hay llaves
}

const App = () => {
  const [syncId, setSyncId] = useState(() => localStorage.getItem('matriz_sync_id') || '');
  const [isSyncing, setIsSyncing] = useState(false);
  
  // Datos por defecto para usuarios nuevos
  const defaultTasks = [
    { id: 1, title: 'Informe Mensual', importance: 90, size: 8, progress: 0, completed: false, deadline: new Date().toISOString().split('T')[0], recurrence: 'monthly', delegatedTo: '', subtasks: [], useChecklist: false },
    { id: 2, title: 'Proyecto Web', importance: 70, size: 9, progress: 33, completed: false, deadline: new Date(Date.now() + 86400000 * 5).toISOString().split('T')[0], recurrence: 'none', delegatedTo: '', useChecklist: true, subtasks: [{id: 1, text: 'Diseño', done: true}, {id: 2, text: 'Código', done: false}, {id: 3, text: 'Test', done: false}] },
  ];

  // --- 🛡️ SISTEMA DE MIGRACIÓN DE DATOS ---
  // Esta función repara tareas viejas que no tengan los campos nuevos
  const migrateTask = (task) => {
    return {
      id: task.id || Date.now(),
      title: task.title || 'Sin título',
      importance: task.importance || 50,
      deadline: task.deadline || new Date().toISOString().split('T')[0],
      completed: task.completed || false,
      // Inyección de campos nuevos V5
      size: task.size || 5,
      progress: task.progress || 0,
      recurrence: task.recurrence || 'none',
      delegatedTo: task.delegatedTo || '',
      delegatedDate: task.delegatedDate || new Date().toISOString().split('T')[0],
      delegatedNote: task.delegatedNote || '',
      useChecklist: task.useChecklist || false,
      subtasks: Array.isArray(task.subtasks) ? task.subtasks : [] 
    };
  };

  const [tasks, setTasks] = useState(() => {
    try {
      // Intentamos recuperar datos de cualquier versión anterior
      let local = localStorage.getItem('matriz_tasks');
      if (!local) local = localStorage.getItem('matriz_tasks_v4');
      
      if (local) {
        const parsed = JSON.parse(local);
        // Migramos cada tarea encontrada
        return Array.isArray(parsed) ? parsed.map(migrateTask) : defaultTasks;
      }
      return defaultTasks;
    } catch (e) {
      return defaultTasks;
    }
  });

  const [config, setConfig] = useState(() => {
    const local = localStorage.getItem('matriz_config');
    return local ? JSON.parse(local) : { daysThreshold: 3, importanceThreshold: 50, urgencyMaxDays: 30 };
  });

  // --- ESTADOS UI ---
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [viewMode, setViewMode] = useState('matrix');
  const [tempSyncId, setTempSyncId] = useState('');
  
  const today = new Date().toISOString().split('T')[0];
  
  // Estado del formulario
  const [formData, setFormData] = useState({ 
    title: '', importance: 50, size: 5, deadline: today, 
    progress: 0, recurrence: 'none', 
    delegatedTo: '', delegatedDate: today, delegatedNote: '',
    useChecklist: false, subtasks: []
  });
  const [newSubtaskText, setNewSubtaskText] = useState('');

  // --- SINCRONIZACIÓN NUBE ---
  useEffect(() => {
    if (!syncId || !db) return;
    setIsSyncing(true);
    const docRef = doc(db, 'matrices', syncId);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      setIsSyncing(false);
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.tasks) setTasks(data.tasks.map(migrateTask)); // Migramos al recibir de la nube también
        if (data.config) setConfig(data.config);
      } else {
        setDoc(docRef, { tasks, config }, { merge: true });
      }
    });
    return () => unsubscribe();
  }, [syncId]);

  const saveData = (newTasks, newConfig) => {
    if (newTasks) setTasks(newTasks);
    if (newConfig) setConfig(newConfig);
    const tSave = newTasks || tasks;
    const cSave = newConfig || config;
    
    localStorage.setItem('matriz_tasks', JSON.stringify(tSave));
    localStorage.setItem('matriz_config', JSON.stringify(cSave));

    if (syncId && db) {
      setIsSyncing(true);
      setDoc(doc(db, 'matrices', syncId), { tasks: tSave, config: cSave, lastUpdated: new Date().toISOString() }, { merge: true })
        .then(() => setIsSyncing(false));
    }
  };

  // --- FECHAS INTELIGENTES (Nombre del mes, semana...) ---
  const getWeekNumber = (d) => {
    d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay()||7));
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(),0,1));
    return Math.ceil(( ( (d - yearStart) / 86400000) + 1)/7);
  }

  const formatRecurrenceTitle = (baseTitle, date, type) => {
    const cleanTitle = baseTitle.replace(/\s*\(.*\)$/, ''); // Quita sufijos anteriores
    let suffix = '';
    const d = new Date(date);
    
    if (type === 'monthly') {
      const month = d.toLocaleDateString('es-ES', { month: 'long' });
      suffix = `(${month.charAt(0).toUpperCase() + month.slice(1)})`;
    } else if (type === 'weekly') {
      suffix = `(Semana ${getWeekNumber(d)})`;
    } else if (type === 'daily') {
      const day = d.toLocaleDateString('es-ES', { weekday: 'long' });
      suffix = `(${day.charAt(0).toUpperCase() + day.slice(1)})`;
    }
    return `${cleanTitle} ${suffix}`;
  };

  // --- LÓGICA MATRIZ ---
  const getDaysRemaining = (deadline) => {
    const now = new Date(); now.setHours(0,0,0,0);
    const target = new Date(deadline); target.setHours(0,0,0,0);
    return Math.ceil((target - now) / (1000 * 60 * 60 * 24));
  };

  const getQuadrant = (task) => {
    const days = getDaysRemaining(task.deadline);
    const urgent = days <= config.daysThreshold;
    const important = task.importance >= config.importanceThreshold;
    if (important && urgent) return 'q1';
    if (important && !urgent) return 'q2';
    if (!important && urgent) return 'q3';
    return 'q4';
  };

  // --- MANEJADORES DE ACCIÓN ---
  const handleCompleteTask = (task) => {
    let newTasks = [...tasks];
    // 1. Completar la actual
    newTasks = newTasks.map(t => t.id === task.id ? { ...t, completed: !t.completed, progress: 100 } : t);

    // 2. Generar siguiente si es recurrente
    if (!task.completed && task.recurrence && task.recurrence !== 'none') {
      let nextDate = new Date(task.deadline);
      if (task.recurrence === 'daily') nextDate.setDate(nextDate.getDate() + 1);
      if (task.recurrence === 'weekly') nextDate.setDate(nextDate.getDate() + 7);
      if (task.recurrence === 'monthly') nextDate.setMonth(nextDate.getMonth() + 1);
      if (task.recurrence === 'completion') { nextDate = new Date(); nextDate.setDate(nextDate.getDate() + 1); }

      const nextDateStr = nextDate.toISOString().split('T')[0];
      const newTitle = formatRecurrenceTitle(task.title, nextDateStr, task.recurrence);

      newTasks.push({
        ...task, id: Date.now(), title: newTitle, deadline: nextDateStr,
        completed: false, progress: 0, subtasks: task.subtasks.map(s => ({ ...s, done: false }))
      });
    }
    saveData(newTasks, null);
  };

  // --- CHECKLIST LOGIC ---
  const addSubtask = () => {
    if (!newSubtaskText.trim()) return;
    const newSub = { id: Date.now(), text: newSubtaskText, done: false };
    const updated = [...formData.subtasks, newSub];
    const progress = Math.round((updated.filter(s => s.done).length / updated.length) * 100);
    setFormData({ ...formData, subtasks: updated, progress });
    setNewSubtaskText('');
  };

  const toggleSubtask = (subId) => {
    const updated = formData.subtasks.map(s => s.id === subId ? { ...s, done: !s.done } : s);
    const progress = Math.round((updated.filter(s => s.done).length / updated.length) * 100);
    setFormData({ ...formData, subtasks: updated, progress });
  };

  const removeSubtask = (subId) => {
    const updated = formData.subtasks.filter(s => s.id !== subId);
    const progress = updated.length > 0 ? Math.round((updated.filter(s => s.done).length / updated.length) * 100) : 0;
    setFormData({ ...formData, subtasks: updated, progress });
  };

  const handleSaveTask = () => {
    if (!formData.title.trim()) return;
    let newTasks;
    if (editingId) {
      newTasks = tasks.map(t => t.id === editingId ? { ...t, ...formData } : t);
    } else {
      newTasks = [...tasks, { ...formData, id: Date.now(), completed: false }];
    }
    saveData(newTasks, null);
    closeModal();
  };

  const handleDelete = (id) => {
    if(confirm('¿Eliminar definitivamente?')) saveData(tasks.filter(t => t.id !== id), null);
  };

  const toggleComplete = (id) => {
    const t = tasks.find(x => x.id === id);
    if(t) handleCompleteTask(t);
  };

  // --- MODALES ---
  const openNewModal = () => { 
    setEditingId(null); 
    setFormData({ 
      title: '', importance: 50, size: 5, progress: 0, deadline: today, 
      recurrence: 'none', delegatedTo: '', delegatedDate: today, delegatedNote: '', useChecklist: false, subtasks: []
    }); 
    setIsModalOpen(true); 
  };
  
  const openEditModal = (t) => { 
    setEditingId(t.id); 
    setFormData(migrateTask(t)); // Migrar al abrir por si acaso
    setIsModalOpen(true); 
  };
  
  const closeModal = () => { setIsModalOpen(false); setEditingId(null); };

  // --- VISUAL ---
  const QUADRANT_CONFIG = {
    q1: { label: '¡ACTUAR!', emoji: '💣', color: '#ef4444', text: 'text-red-700', light: '#fee2e2' },
    q2: { label: 'PLANIFICAR', emoji: '💰', color: '#3b82f6', text: 'text-blue-700', light: '#dbeafe' },
    q3: { label: 'DELEGAR', emoji: '🔥', color: '#f97316', text: 'text-orange-700', light: '#ffedd5' },
    q4: { label: 'IGNORAR', emoji: '😴', color: '#9ca3af', text: 'text-gray-700', light: '#f3f4f6' },
  };
  const OVERDUE_COLOR = '#334155'; 

  // --- COMPONENTE BOLA ---
  const BubbleTask = ({ task }) => {
    const daysLeft = getDaysRemaining(task.deadline);
    const isOverdue = daysLeft < 0;
    const quadrant = getQuadrant(task);
    const configStyle = QUADRANT_CONFIG[quadrant];
    const mainColor = isOverdue ? OVERDUE_COLOR : configStyle.color;
    
    // Coordenadas
    let xPos = (daysLeft / config.urgencyMaxDays) * 100;
    xPos = Math.max(5, Math.min(95, xPos)); 
    let yPos = 100 - task.importance;
    yPos = Math.max(5, Math.min(95, yPos));
    
    const sizePx = 40 + (task.size || 5) * 8;
    const isDelegated = task.delegatedTo && task.delegatedTo.trim() !== '';
    
    // Estilos dinámicos
    const borderStyle = isDelegated ? '4px dashed white' : '2px solid white';
    const backgroundStyle = `linear-gradient(to top, ${mainColor} ${task.progress}%, ${isOverdue ? '#94a3b8' : configStyle.light} ${task.progress}%)`;

    return (
      <div 
        onClick={() => openEditModal(task)}
        className="absolute flex flex-col items-center justify-center rounded-full cursor-pointer hover:scale-110 transition-transform z-10 group text-white overflow-hidden shadow-lg"
        style={{ 
          left: `${xPos}%`, top: `${yPos}%`, width: `${sizePx}px`, height: `${sizePx}px`,
          transform: 'translate(-50%, -50%)', // Centrado perfecto
          background: backgroundStyle, border: borderStyle,
          color: task.progress > 50 ? 'white' : (isOverdue ? 'white' : 'black') 
        }}
      >
        {isDelegated && <div className="absolute -top-1 -right-1 bg-slate-700 text-white rounded-full p-1 shadow-sm z-20"><User size={10} /></div>}
        {task.recurrence && task.recurrence !== 'none' && <div className="absolute top-1 left-1/2 -translate-x-1/2 opacity-70"><Repeat size={10} /></div>}
        
        <span className="text-lg drop-shadow-md z-10">{configStyle.emoji}</span>
        <span className="text-[9px] font-bold truncate max-w-[90%] z-10 px-1 leading-tight text-center drop-shadow-sm">{task.title}</span>

        {/* Tooltip */}
        <div className="absolute -bottom-24 opacity-0 group-hover:opacity-100 bg-slate-800 text-white text-xs rounded-lg p-3 whitespace-nowrap transition-opacity pointer-events-none z-50 shadow-xl flex flex-col items-start min-w-[150px]">
          <span className="font-bold text-sm mb-1">{task.title}</span>
          <span className="text-[10px] opacity-80 flex items-center gap-1"><CalendarIcon size={10}/> {isOverdue ? '¡VENCIDA!' : `${daysLeft} días`}</span>
          <span className="text-[10px] opacity-80 flex items-center gap-1">
            {task.useChecklist ? <CheckSquare2 size={10}/> : <Percent size={10}/>} 
            {task.useChecklist ? `${task.subtasks.filter(s=>s.done).length}/${task.subtasks.length} acciones` : `${task.progress}% completado`}
          </span>
        </div>
        <button onClick={(e) => { e.stopPropagation(); toggleComplete(task.id); }} className="absolute bottom-1 bg-white/20 hover:bg-white/40 rounded-full p-1 transition-colors z-20 backdrop-blur-sm"><CheckCircle2 size={12} /></button>
      </div>
    );
  };

  const activeTasks = tasks.filter(t => !t.completed);
  const completedTasks = tasks.filter(t => t.completed);

  return (
    <div className="h-[100dvh] bg-slate-50 font-sans flex flex-col overflow-hidden text-slate-800">
      
      {/* HEADER */}
      <div className="absolute top-4 right-4 z-50 flex gap-2 items-center">
        {syncId && <div className="hidden md:flex items-center gap-1 text-xs font-mono bg-blue-50 text-blue-600 px-2 py-1 rounded-full border border-blue-100 mr-2 animate-pulse">☁️ {syncId}</div>}
        <button onClick={() => setIsSyncModalOpen(true)} className={`p-3 rounded-full shadow-sm border ${syncId ? 'bg-blue-50 text-blue-600' : 'bg-white text-slate-400'}`}><Cloud size={24}/></button>
        <div className="h-8 w-px bg-slate-300 mx-1"></div>
        <button onClick={() => setViewMode('matrix')} className={`p-3 rounded-full shadow-sm border ${viewMode === 'matrix' ? 'bg-slate-800 text-white' : 'bg-white text-slate-500'}`}><LayoutGrid size={24} /></button>
        <button onClick={() => setViewMode('list')} className={`p-3 rounded-full shadow-sm border ${viewMode === 'list' ? 'bg-slate-800 text-white' : 'bg-white text-slate-500'}`}><List size={24} /></button>
        <button onClick={() => setViewMode('history')} className={`p-3 rounded-full shadow-sm border relative ${viewMode === 'history' ? 'bg-slate-800 text-white' : 'bg-white text-slate-500'}`}><Archive size={24} /></button>
        <button onClick={() => setIsConfigOpen(!isConfigOpen)} className="p-3 bg-white rounded-full shadow-sm border text-slate-500 ml-2"><Settings size={24} /></button>
        <button onClick={openNewModal} className="p-3 bg-indigo-600 text-white rounded-full shadow-lg active:scale-95 transition-transform ml-1 hover:bg-indigo-700"><Plus size={24} /></button>
      </div>

      <div className="absolute top-6 left-6 z-40 pointer-events-none opacity-40">
        <h1 className="text-3xl font-black tracking-tighter text-slate-900 uppercase">
          {viewMode === 'matrix' ? 'Radar de Tareas' : viewMode === 'list' ? 'Lista Activa' : 'Archivo'}
        </h1>
      </div>

      <main className="flex-1 relative w-full h-full overflow-hidden">
        {viewMode === 'matrix' && (
          <div className="w-full h-full relative overflow-hidden bg-slate-100 cursor-crosshair">
            <div className="absolute top-0 bottom-0 w-0.5 bg-red-300/50 border-l border-dashed border-red-400 z-0" style={{ left: `${(config.daysThreshold / config.urgencyMaxDays) * 100}%` }}></div>
            {/* Límite Importancia: 10 GRADOS */}
            <div className="absolute h-0.5 bg-blue-300/50 border-t border-dashed border-blue-400 z-0 pointer-events-none" style={{ top: `${100 - config.importanceThreshold}%`, left: '-50%', width: '200%', transform: 'rotate(-10deg)', transformOrigin: 'center' }}></div>
            <div className="absolute bottom-2 left-4 text-xs font-bold text-slate-400">HOY</div>
            <div className="absolute bottom-2 right-4 text-xs font-bold text-slate-400">FUTURO</div>
            <div className="absolute top-4 left-2 text-xs font-bold text-slate-400 -rotate-90 origin-left">IMPORTANTE</div>
            {activeTasks.map(task => <BubbleTask key={task.id} task={task} />)}
          </div>
        )}

        {viewMode === 'list' && (
          <div className="h-full overflow-y-auto p-6 pt-20 pb-24">
            <div className="max-w-2xl mx-auto space-y-4">
              {activeTasks.sort((a,b) => b.importance - a.importance).map(t => (
                <div key={t.id} className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm flex items-center justify-between group relative overflow-hidden">
                  <div className="absolute bottom-0 left-0 h-1 bg-indigo-100 w-full"><div className="h-full bg-indigo-500" style={{width: `${t.progress}%`}}></div></div>
                  <div className="flex-1 z-10">
                    <div className="flex items-center gap-2">
                      {t.recurrence !== 'none' && <Repeat size={14} className="text-blue-500"/>}
                      {t.delegatedTo && <User size={14} className="text-orange-500"/>}
                      <span className="font-semibold text-slate-800">{t.title}</span>
                    </div>
                    <div className="flex gap-4 mt-1 text-xs text-slate-500">
                      <span>📅 {getDaysRemaining(t.deadline)}d</span>
                      <span>⭐ {t.importance}%</span>
                      {t.useChecklist 
                        ? <span className="flex items-center gap-1"><CheckSquare2 size={12}/> {t.subtasks.filter(s=>s.done).length}/{t.subtasks.length}</span>
                        : <span className="flex items-center gap-1"><Percent size={12}/> {t.progress}%</span>
                      }
                    </div>
                  </div>
                  <div className="flex gap-2 z-10">
                    <button onClick={() => toggleComplete(t.id)} className="p-2 rounded-full bg-green-50 text-green-600 hover:bg-green-100"><CheckCircle2 size={20}/></button>
                    <button onClick={() => openEditModal(t)} className="p-2 rounded-full bg-slate-50 text-slate-500 hover:bg-slate-100"><Edit2 size={20}/></button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {viewMode === 'history' && (
          <div className="h-full overflow-y-auto p-6 pt-20 pb-24 bg-slate-50">
            <div className="max-w-2xl mx-auto">
              <h2 className="text-sm font-bold text-slate-400 mb-4 uppercase tracking-widest border-b pb-2">Completadas ({completedTasks.length})</h2>
              {completedTasks.map(t => (
                <div key={t.id} className="bg-slate-100 p-4 rounded-lg flex items-center justify-between mb-2 opacity-60 hover:opacity-100">
                  <span className="line-through text-slate-500">{t.title}</span>
                  <div className="flex gap-2">
                    <button onClick={() => toggleComplete(t.id)} className="text-blue-500 hover:bg-blue-100 p-1 rounded"><RotateCcw size={18}/></button>
                    <button onClick={() => handleDelete(t.id)} className="text-red-400 hover:bg-red-100 p-1 rounded"><Trash2 size={18}/></button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* --- MODAL EDICIÓN COMPLETO --- */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl overflow-y-auto max-h-[90vh]">
            <h2 className="font-black text-slate-800 text-xl mb-4">{editingId ? 'Editar' : 'Nueva'} Misión</h2>
            <div className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase">Qué hacer</label>
                <input autoFocus type="text" value={formData.title} onChange={(e) => setFormData({...formData, title: e.target.value})} className="w-full p-3 bg-slate-50 rounded-xl text-lg font-bold border-b-2 border-slate-200 outline-none" placeholder="Nombre de la tarea..." />
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase">Límite</label>
                  <input type="date" value={formData.deadline} onChange={(e) => setFormData({...formData, deadline: e.target.value})} className="w-full p-2 bg-slate-50 rounded-lg text-sm" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase">Recurrencia</label>
                  <select value={formData.recurrence} onChange={(e) => setFormData({...formData, recurrence: e.target.value})} className="w-full p-2 bg-slate-50 rounded-lg text-sm">
                    <option value="none">Una vez</option>
                    <option value="daily">Diaria</option>
                    <option value="weekly">Semanal</option>
                    <option value="monthly">Mensual</option>
                    <option value="completion">Al terminar</option>
                  </select>
                </div>
              </div>

              {/* SECCIÓN PROGRESO (SLIDER O CHECKLIST) */}
              <div className="bg-slate-50 p-3 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-slate-500">Modo de Progreso</span>
                  <button onClick={() => setFormData({...formData, useChecklist: !formData.useChecklist})} className="text-xs bg-white border px-2 py-1 rounded shadow-sm text-indigo-600 font-bold">
                    {formData.useChecklist ? 'Cambiar a Manual' : 'Cambiar a Lista'}
                  </button>
                </div>

                {formData.useChecklist ? (
                  // MODO CHECKLIST
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input type="text" value={newSubtaskText} onChange={(e) => setNewSubtaskText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addSubtask()} className="flex-1 p-2 border rounded-lg text-sm" placeholder="Añadir paso..." />
                      <button onClick={addSubtask} className="text-indigo-600"><PlusCircle size={24}/></button>
                    </div>
                    <div className="max-h-32 overflow-y-auto space-y-1 custom-scrollbar">
                      {formData.subtasks.map(sub => (
                        <div key={sub.id} className="flex items-center gap-2 bg-white p-2 rounded border border-slate-100">
                          <input type="checkbox" checked={sub.done} onChange={() => toggleSubtask(sub.id)} className="accent-indigo-500 w-4 h-4" />
                          <span className={`flex-1 text-xs ${sub.done ? 'line-through text-slate-400' : 'text-slate-700'}`}>{sub.text}</span>
                          <button onClick={() => removeSubtask(sub.id)} className="text-red-300 hover:text-red-500"><MinusCircle size={16}/></button>
                        </div>
                      ))}
                      {formData.subtasks.length === 0 && <span className="text-xs text-slate-400 italic">Sin acciones definidas</span>}
                    </div>
                    <div className="text-right text-xs font-mono font-bold text-indigo-600">{formData.progress}% completado</div>
                  </div>
                ) : (
                  // MODO SLIDER MANUAL
                  <>
                    <div className="flex items-center gap-2">
                      <Percent size={16} className="text-indigo-500"/>
                      <span className="text-xs font-bold uppercase text-slate-500 flex-1">Progreso Manual</span>
                      <span className="font-mono font-bold">{formData.progress}%</span>
                    </div>
                    <input type="range" min="0" max="100" value={formData.progress} onChange={(e) => setFormData({...formData, progress: Number(e.target.value)})} className="w-full h-2 bg-slate-200 rounded-lg accent-indigo-500" />
                  </>
                )}
                
                <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                  <AlertCircle size={16} className="text-purple-500"/>
                  <span className="text-xs font-bold uppercase text-slate-500 flex-1">Importancia</span>
                  <span className="font-mono font-bold">{formData.importance}%</span>
                </div>
                <input type="range" min="0" max="100" value={formData.importance} onChange={(e) => setFormData({...formData, importance: Number(e.target.value)})} className="w-full h-2 bg-slate-200 rounded-lg accent-purple-500" />
              </div>

              <div className="space-y-2 border-t pt-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1"><User size={12}/> Delegar a</label>
                <input type="text" value={formData.delegatedTo} onChange={(e) => setFormData({...formData, delegatedTo: e.target.value})} className="w-full p-2 bg-orange-50/50 border border-orange-100 rounded-lg text-sm text-orange-800" placeholder="Nombre de la persona..." />
                
                {formData.delegatedTo && (
                  <div className="grid grid-cols-2 gap-2 animate-in slide-in-from-top-2 fade-in duration-200">
                    <div className="col-span-1">
                        <label className="text-[9px] font-bold text-orange-400 uppercase flex items-center gap-1 mb-1"><CalendarClock size={10}/> Fecha</label>
                        <input type="date" value={formData.delegatedDate} onChange={(e) => setFormData({...formData, delegatedDate: e.target.value})} className="w-full p-1.5 bg-orange-50/50 border border-orange-100 rounded text-xs" />
                    </div>
                    <div className="col-span-2">
                        <label className="text-[9px] font-bold text-orange-400 uppercase flex items-center gap-1 mb-1"><MessageSquare size={10}/> Comentario</label>
                        <input type="text" value={formData.delegatedNote} onChange={(e) => setFormData({...formData, delegatedNote: e.target.value})} className="w-full p-2 bg-orange-50/50 border border-orange-100 rounded-lg text-xs italic" placeholder="Nota para el delegado..." />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-2">
                <button onClick={closeModal} className="flex-1 py-3 rounded-xl text-slate-500 font-bold bg-slate-100">Cancelar</button>
                <button onClick={handleSaveTask} className="flex-[2] bg-slate-900 text-white font-bold py-3 rounded-xl shadow-lg">Guardar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL SYNC Y CONFIG --- */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-2xl text-center">
            <Cloud size={40} className="mx-auto text-blue-500 mb-2"/>
            <h2 className="font-bold text-lg">Sincronización</h2>
            {syncId ? (
               <div className="my-4 p-4 bg-green-50 rounded-xl border border-green-100">
                 <p className="text-green-800 font-mono text-xl">{syncId}</p>
                 <button onClick={() => { setSyncId(''); localStorage.removeItem('matriz_sync_id'); }} className="text-xs text-red-500 underline mt-2">Desconectar</button>
               </div>
            ) : (
              <div className="my-4">
                <input type="text" value={tempSyncId} onChange={(e) => setTempSyncId(e.target.value)} className="w-full p-3 bg-slate-50 border rounded-lg text-center font-mono uppercase" placeholder="NOMBRE-CLAVE" />
                <button onClick={() => { setSyncId(tempSyncId.trim().toUpperCase()); setIsSyncModalOpen(false); }} className="w-full bg-blue-600 text-white font-bold py-2 rounded-lg mt-2 shadow">Conectar</button>
              </div>
            )}
            <button onClick={() => setIsSyncModalOpen(false)} className="text-slate-400 text-sm">Cerrar</button>
          </div>
        </div>
      )}
      
      {isConfigOpen && (
        <div className="absolute top-20 right-4 z-50 w-72 bg-white p-5 rounded-xl shadow-xl border border-slate-100 animate-in slide-in-from-top-2">
          <h3 className="text-xs font-bold text-slate-400 uppercase mb-4">Ajustes del Radar</h3>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold block mb-1">Límite Días (Urgencia)</label>
              <input type="range" min="0" max="30" value={config.daysThreshold} onChange={(e) => saveData(null, {...config, daysThreshold: Number(e.target.value)})} className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-800"/>
              <div className="text-right text-xs font-mono">{config.daysThreshold}d</div>
            </div>
            <div>
              <label className="text-xs font-bold block mb-1">Límite Importancia</label>
              <input type="range" min="0" max="100" value={config.importanceThreshold} onChange={(e) => saveData(null, {...config, importanceThreshold: Number(e.target.value)})} className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-800"/>
              <div className="text-right text-xs font-mono">{config.importanceThreshold}%</div>
            </div>
            <div>
              <label className="text-xs font-bold block mb-1">Escala de Tiempo (Zoom X)</label>
              <input type="range" min="7" max="90" value={config.urgencyMaxDays} onChange={(e) => saveData(null, {...config, urgencyMaxDays: Number(e.target.value)})} className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-800"/>
              <div className="text-right text-xs font-mono">{config.urgencyMaxDays}d visualizados</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;