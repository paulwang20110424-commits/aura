use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::{watch, Semaphore};
use tokio_util::sync::CancellationToken;

pub struct TaskHandle {
    pub cancel: CancellationToken,
    pub pause_tx: watch::Sender<bool>,
    pub pause_rx: watch::Receiver<bool>,
    pub skip_current: Arc<AtomicBool>,
}

/// Manages bounded parallel task execution and per-task real-time controls
/// (cancellation, pause/resume, and skip-current-step signals).
pub struct ExecutionManager {
    max_parallel: AtomicUsize,
    semaphore: Arc<Mutex<Arc<Semaphore>>>,
    handles: Mutex<HashMap<String, TaskHandle>>,
}

impl ExecutionManager {
    pub fn new(max_parallel: usize) -> Self {
        let bounded = max_parallel.clamp(1, 6);
        Self {
            max_parallel: AtomicUsize::new(bounded),
            semaphore: Arc::new(Mutex::new(Arc::new(Semaphore::new(bounded)))),
            handles: Mutex::new(HashMap::new()),
        }
    }

    pub fn max_parallel(&self) -> usize {
        self.max_parallel.load(Ordering::SeqCst)
    }

    pub fn set_max_parallel(&self, max_parallel: usize) {
        let bounded = max_parallel.clamp(1, 6);
        self.max_parallel.store(bounded, Ordering::SeqCst);
        let mut sem = self.semaphore.lock().expect("semaphore mutex");
        *sem = Arc::new(Semaphore::new(bounded));
    }

    pub fn semaphore(&self) -> Arc<Semaphore> {
        Arc::clone(&self.semaphore.lock().expect("semaphore mutex"))
    }

    pub fn register(&self, task_id: &str) -> (CancellationToken, watch::Receiver<bool>, Arc<AtomicBool>) {
        let cancel = CancellationToken::new();
        let (pause_tx, pause_rx) = watch::channel(false);
        let skip_current = Arc::new(AtomicBool::new(false));
        let handle = TaskHandle {
            cancel: cancel.clone(),
            pause_tx,
            pause_rx: pause_rx.clone(),
            skip_current: Arc::clone(&skip_current),
        };
        self.handles
            .lock()
            .expect("handles mutex")
            .insert(task_id.to_string(), handle);
        (cancel, pause_rx, skip_current)
    }

    pub fn cancel(&self, task_id: &str) -> bool {
        if let Some(h) = self.handles.lock().expect("handles mutex").get(task_id) {
            h.cancel.cancel();
            true
        } else {
            false
        }
    }

    pub fn set_paused(&self, task_id: &str, paused: bool) -> bool {
        if let Some(h) = self.handles.lock().expect("handles mutex").get(task_id) {
            let _ = h.pause_tx.send(paused);
            true
        } else {
            false
        }
    }

    pub fn request_skip_step(&self, task_id: &str) -> bool {
        if let Some(h) = self.handles.lock().expect("handles mutex").get(task_id) {
            h.skip_current.store(true, Ordering::SeqCst);
            let _ = h.pause_tx.send(false);
            true
        } else {
            false
        }
    }

    pub fn cancel_all(&self) {
        let guard = self.handles.lock().expect("handles mutex");
        for h in guard.values() {
            h.cancel.cancel();
        }
    }

    pub fn remove(&self, task_id: &str) {
        self.handles.lock().expect("handles mutex").remove(task_id);
    }
}
