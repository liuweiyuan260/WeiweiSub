// WeiweiSub application core: shared types, App state, cross-module declarations.
#pragma once

#include "http.hpp"
#include "json.hpp"
#include "util.hpp"

#include <atomic>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace ww {

constexpr const char *kAppName = "WeiweiSub";
constexpr const char *kVersion = "1.1.2";

// v1.1 storage constants (docs/API.md §7). Threshold is 8 GiB per contract;
// WEIWEISUB_LOW_SPACE_THRESHOLD_BYTES overrides it for tests only.
constexpr long long kLowSpaceThresholdBytes = 8LL * 1024 * 1024 * 1024;  // 8 GiB
constexpr long long kDownloadMarginBytes = 256LL * 1024 * 1024;         // model + 256 MB
constexpr long long kMigrationMarginBytes = 256LL * 1024 * 1024;        // source + 256 MB
constexpr long long kWriteLowSpaceBytes = 100LL * 1024 * 1024;          // export/burn floor

// ------------------------------- Cue --------------------------------------
struct Cue {
  std::string id;
  long long start = 0;  // ms
  long long end = 0;    // ms
  std::string text;
  std::string speaker;
};

inline Json cueToJson(const Cue &c) {
  Json j = Json::object();
  j["id"] = c.id;
  j["start"] = c.start;
  j["end"] = c.end;
  j["text"] = c.text;
  if (!c.speaker.empty()) j["speaker"] = c.speaker;
  return j;
}

inline Cue cueFromJson(const Json &j) {
  Cue c;
  c.id = j["id"].asString();
  c.start = j["start"].asInt(0);
  c.end = j["end"].asInt(0);
  c.text = j["text"].asString();
  c.speaker = j["speaker"].asString();
  return c;
}

inline std::vector<Cue> cuesFromJson(const Json &arr) {
  std::vector<Cue> out;
  if (!arr.isArray()) return out;
  for (const auto &c : arr.items()) out.push_back(cueFromJson(c));
  return out;
}

// ------------------------------- Jobs -------------------------------------
enum class JobState { Queued = 0, Running = 1, Done = 2, Error = 3, Cancelled = 4 };

struct Job {
  std::string id;
  std::string type;
  std::string stage;
  std::string message;
  std::string error;
  std::string modelId;
  std::atomic<int> state{static_cast<int>(JobState::Queued)};
  std::atomic<bool> cancelRequested{false};
  long long createdAt = 0;
  long long updatedAt = 0;
  double progress = 0.0;
  Json result;
  mutable std::mutex mu;

  Job(std::string i, std::string t) : id(std::move(i)), type(std::move(t)) {
    createdAt = updatedAt = nowMs();
  }
  bool cancelled() const { return cancelRequested.load(); }
  void setStage(const std::string &st, double p, const std::string &msg,
                bool updateMsg = true);
  void setProgress(double p, const std::string &msg = "");
  void setMessage(const std::string &msg);
  void complete(Json res);
  void fail(const std::string &err);
  void markCancelled();
  std::string stateStr() const;
  Json toJson() const;
};

// ------------------------------- Models -----------------------------------
struct ModelFile {
  std::string name;
  std::string path;   // path inside model dir
  long long sizeBytes = 0;
  std::string sha256;
  std::vector<std::string> urls;
};

struct ModelDef {
  std::string id;
  std::string name;
  std::string subtitle;
  std::string description;
  std::string source;
  std::string kind = "asr";
  std::vector<std::string> languages;
  std::vector<std::string> tags;
  long long sizeBytes = 0;
  int order = 100;
  bool isDefault = false;
  std::vector<ModelFile> files;
};

struct DownloadState {
  std::string state = "missing";  // missing|downloading|verifying|error|ready
  double progress = 0.0;
  std::shared_ptr<Job> job;
  std::string error;
  std::string jobId;
};

// ------------------------------- App --------------------------------------
struct App {
  static App &get();

  bool debug = false;
  bool dev = false;
  bool headless = false;
  bool multi = false;
  bool noWebview = false;
  bool verbose = false;
  bool repairPermissionsOnly = false;  // --repair-permissions (one-time ACL repair)
  bool checkPermissionsOnly = false;   // --check-permissions (read-only ACL report)
  std::string targetUser;              // --target-user: account to grant Modify to

  std::string exeDir;
  std::string resDir;
  std::string webDir;
  std::string dataDir;
  std::string modelsDir;
  std::string mediaDir;
  std::string cacheDir;
  std::string exportsDir;
  std::string videosDir;
  std::string logsDir;
  std::string registryPath;
  std::string registryLoadedFrom;
  std::string ffmpegPath;
  std::string ffmpegVersion;
  bool ffmpegOk = false;
  std::string sherpaDir;
  std::string genaiDir;
  std::string qwenDir;
  std::string qwenDirSource;
  std::string vadModelPath;
  std::string qwenError;

  int port = 0;
  std::string webUrl;
  std::string launchError;

  std::vector<ModelDef> models;
  std::mutex modelsMu;
  std::map<std::string, DownloadState> downloads;

  std::mutex jobsMu;
  std::map<std::string, std::shared_ptr<Job>> jobs;
  std::vector<std::string> jobOrder;

  // ---- v1.1 storage settings (settings.json + env/CLI overrides) ----
  std::string settingsPath;
  std::string defaultDataDir;
  std::string defaultModelsDir;
  std::string defaultMediaDir;
  std::string defaultExportsDir;
  std::string defaultVideosDir;
  // Persisted raw overrides ("" = use default). For env/CLI-locked keys these
  // keep the value loaded from settings.json so a test override is not persisted.
  std::string rawModelsDir;
  std::string rawMediaDir;
  std::string rawExportsDir;
  std::string rawVideosDir;
  bool modelsDirLocked = false;
  bool mediaDirLocked = false;
  bool exportsDirLocked = false;
  bool videosDirLocked = false;
  mutable std::mutex storageMu;

  struct StorageState {
    std::string modelsDir, mediaDir, exportsDir, videosDir;
    std::string rawModelsDir, rawMediaDir, rawExportsDir, rawVideosDir;
    bool modelsLocked = false, mediaLocked = false, exportsLocked = false,
         videosLocked = false;
  };
  StorageState storageState() const {
    std::lock_guard<std::mutex> lk(storageMu);
    StorageState s;
    s.modelsDir = modelsDir;
    s.mediaDir = mediaDir;
    s.exportsDir = exportsDir;
    s.videosDir = videosDir;
    s.rawModelsDir = rawModelsDir;
    s.rawMediaDir = rawMediaDir;
    s.rawExportsDir = rawExportsDir;
    s.rawVideosDir = rawVideosDir;
    s.modelsLocked = modelsDirLocked;
    s.mediaLocked = mediaDirLocked;
    s.exportsLocked = exportsDirLocked;
    s.videosLocked = videosDirLocked;
    return s;
  }
  void setStorageState(const StorageState &s) {
    std::lock_guard<std::mutex> lk(storageMu);
    modelsDir = s.modelsDir;
    mediaDir = s.mediaDir;
    exportsDir = s.exportsDir;
    videosDir = s.videosDir;
    rawModelsDir = s.rawModelsDir;
    rawMediaDir = s.rawMediaDir;
    rawExportsDir = s.rawExportsDir;
    rawVideosDir = s.rawVideosDir;
    modelsDirLocked = s.modelsLocked;
    mediaDirLocked = s.mediaLocked;
    exportsDirLocked = s.exportsLocked;
    videosDirLocked = s.videosLocked;
  }

  // UI hooks (set by main.cpp).
  HWND hwnd = nullptr;
  std::function<void(const std::string &)> onWindowAction;
  std::function<void()> onQuit;
  bool quitRequested = false;

  bool init(const std::vector<std::string> &args, std::string *err);
  void shutdown();

  std::shared_ptr<Job> startJob(const std::string &type,
                                const std::string &prefix,
                                std::function<void(std::shared_ptr<Job>)> fn);
  std::shared_ptr<Job> runJobInline(const std::string &type,
                                    const std::string &prefix,
                                    std::function<void(std::shared_ptr<Job>)> fn);
  std::shared_ptr<Job> getJob(const std::string &id);
  Json jobsJson();
  bool cancelJob(const std::string &id);

  // HTTP entry points
  HttpResponse handleRequest(const HttpRequest &req);
  HttpResponse handleStatic(const HttpRequest &req);
  HttpResponse handleMedia(const HttpRequest &req);
  HttpResponse handleApi(const HttpRequest &req);
};

// ------------------------------- modules ----------------------------------
// storage.cpp (v1.1 storage paths, settings.json, migration, folder picker, space checks)
void initStorage(App &app, const std::vector<std::string> &args);
bool saveStorageSettings(App &app, std::string *err);
// True if a configured storage dir exists but current user cannot create+delete
// a temp file in it (typical: folder created by an elevated process; ACL only
// grants Users RX/W, no DELETE -> deleting models/exports fails).
bool storageNeedsRepair(const App &app);
// Best-effort: ensure dirs exist, test write+delete, grant current user Modify
// (icacls) where needed. Returns true if all dirs are writable+deletable.
// forceGrant=true is used by the elevated helper: an elevated token can always
// write/delete, so testing with it would wrongly report "OK" and grant nothing.
// In that mode we always grant Modify to the target user (and Users), then
// treat icacls success as the result.
bool repairStoragePermissions(App &app, std::string *detail, bool forceGrant = false);
// Read-only report: does each configured dir grant the target (normal) user
// DELETE? Used by --check-permissions and for post-repair diagnostics.
bool verifyStoragePermissions(App &app, std::string *report);
long long lowSpaceThresholdBytes();
bool getVolumeSpace(const std::string &path, long long *freeBytes,
                    long long *totalBytes);
long long dirSizeBytes(const std::string &dir);
std::string storageSuggestRoot();
std::string storageLowSpaceMessage(const std::string &target,
                                   const std::string &path, long long free);
Json buildStorageInfo(App &app);
Json settingsJson(App &app);
HttpResponse updateStorageSettings(App &app, const Json &body);
bool pickFolderDialog(App &app, const std::string &title,
                      const std::string &startPath, std::string &outPath,
                      bool *cancelled, std::string *err, bool *busy);
bool preflightModelDownload(App &app, long long modelBytes,
                            HttpResponse *errResp);
bool preflightOutputDir(App &app, const std::string &dir,
                        const std::string &target, const std::string &label,
                        HttpResponse *errResp);

// media.cpp
Json probeMedia(const std::string &path, const std::string &ffmpeg,
                std::string *err);
Json waveformData(const std::string &path, int buckets,
                  const std::string &ffmpeg, std::string *err);
bool pickMediaFile(std::string &outPath, bool *cancelled, std::string *err);
bool recordingSupported();
bool recordStart(std::string *err, const std::string &dir);
Json recordStop(const std::string &ffmpeg, std::string *err);
bool recordActive();

// asr.cpp
void runTranscribeJob(App &app, std::shared_ptr<Job> job, std::string path,
                      std::string modelId, std::string language,
                      int maxChars);

// qwen.cpp
void runCorrectJob(App &app, std::shared_ptr<Job> job, std::vector<Cue> cues,
                   std::string level);
bool qwenPreloadCheck(App &app, std::string *err);

// models.cpp
void loadModels(App &app);
Json modelsJson(App &app);
Json healthJson(App &app);
Json qwenStatus(App &app);
std::string resolveModelDir(App &app, const std::string &id);
bool modelDownloaded(App &app, const std::string &id);
Json startModelDownload(App &app, const std::string &id, int *httpStatus,
                        std::string *err, std::string *errCode = nullptr,
                        Json *errDetails = nullptr);
bool cancelModelDownload(App &app, const std::string &id, std::string *err);
bool removeModel(App &app, const std::string &id, std::string *err);
std::string findFfmpeg(const App &app);
std::string findModelFile(App &app, const std::string &id,
                          const std::string &relPath);

// burn.cpp
std::string buildAss(const std::vector<Cue> &cues, const Json &style,
                     int width, int height, const std::string &title,
                     bool includeSpeakers);
std::string buildSrt(const std::vector<Cue> &cues, bool includeSpeakers);
std::string buildVtt(const std::vector<Cue> &cues, const std::string &title,
                     bool includeSpeakers);
std::string buildTxt(const std::vector<Cue> &cues, bool includeTimestamps,
                     bool includeSpeakers);
std::string buildLrc(const std::vector<Cue> &cues, const std::string &title,
                     bool includeSpeakers);
void runBurnJob(App &app, std::shared_ptr<Job> job, std::string media,
                std::vector<Cue> cues, Json style, int crf, std::string preset,
                std::string outputName);
void runExportJob(App &app, std::shared_ptr<Job> job, std::string format,
                  std::vector<Cue> cues, Json style, std::string title,
                  bool includeTimestamps, bool includeSpeakers,
                  std::string outputName);

}  // namespace ww
