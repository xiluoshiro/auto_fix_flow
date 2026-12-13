"""Shared C/C++ sample patches for mock engine and seed data."""

SAMPLE_FIX_PATCH_SESSION = """diff --git a/src/network/session_manager.h b/src/network/session_manager.h
index 1a20f4b..6c93d12 100644
--- a/src/network/session_manager.h
+++ b/src/network/session_manager.h
@@ -42,6 +42,7 @@ class SessionManager {
   size_t evictExpired(uint64_t now_ms);
   void registerCloseCallback(SessionCloseCb cb);
+  size_t activeSessionCount() const;
 
  private:
   void onSessionClosed(uint64_t session_id);
diff --git a/src/network/session_manager.cpp b/src/network/session_manager.cpp
index 4b9c210..8e7d341 100644
--- a/src/network/session_manager.cpp
+++ b/src/network/session_manager.cpp
@@ -112,11 +112,15 @@ size_t SessionManager::evictExpired(uint64_t now_ms) {
   std::lock_guard<std::mutex> lock(mu_);
   size_t evicted = 0;
   for (auto it = sessions_.begin(); it != sessions_.end();) {
-    if (it->second->isExpired(now_ms)) {
-      onSessionClosed(it->first);
-      sessions_.erase(it);
-      ++evicted;
-    }
-    ++it;
+    if (it->second && it->second->isExpired(now_ms)) {
+      const uint64_t sid = it->first;
+      it = sessions_.erase(it);
+      onSessionClosed(sid);
+      ++evicted;
+      continue;
+    }
+    ++it;
   }
   return evicted;
 }
diff --git a/src/worker/heartbeat_worker.cpp b/src/worker/heartbeat_worker.cpp
index 7f31c09..22b8e41 100644
--- a/src/worker/heartbeat_worker.cpp
+++ b/src/worker/heartbeat_worker.cpp
@@ -71,7 +71,9 @@ void HeartbeatWorker::runSweepTick() {
   const uint64_t now_ms = clock_->nowMillis();
   if (session_mgr_ == nullptr) {
     return;
   }
-  const size_t evicted = session_mgr_->evictExpired(now_ms);
-  metrics_->recordEvicted(evicted);
+  if (running_.load()) {
+    const size_t evicted = session_mgr_->evictExpired(now_ms);
+    if (evicted > 0 && metrics_ != nullptr) {
+      metrics_->recordEvicted(evicted);
+    }
+  }
 }
"""

SAMPLE_FIX_PATCH_TXN = """diff --git a/src/txn/lock_table.cpp b/src/txn/lock_table.cpp
index 91d2014..55a93e2 100644
--- a/src/txn/lock_table.cpp
+++ b/src/txn/lock_table.cpp
@@ -204,8 +204,10 @@ Status TxnLockTable::rollbackEntry(uint64_t txn_id) {
   std::unique_lock<std::shared_mutex> shard_lock(shard_mu_);
   auto it = active_txns_.find(txn_id);
   if (it == active_txns_.end()) {
     return Status::OK();
   }
-  notifyWaiters(it->second.waiters);
+  auto waiters = std::move(it->second.waiters);
   active_txns_.erase(it);
+  shard_lock.unlock();
+  notifyWaiters(waiters);
   return Status::OK();
 }
"""
