// Node 22+, curl and a clean ported Chromium checkout as working directory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const stable = '320e043c27115e490236803d38a3bac84239eff5'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const pending = new Map()

/** Stage edits only when every pinned input and replacement matches once. */
function stage(path, digest, edits) {
  let text = readFileSync(path, 'utf8')
  assert.equal(sha(text), digest, path)
  for (const [before, after] of edits) {
    assert.equal(text.split(before).length, 2, path)
    text = text.replace(before, () => after)
  }
  pending.set(path, text)
}

// Finish OHOS system font discovery before the renderer stops opening files.
stage('content/renderer/renderer_main.cc', '68f076ef228aad9d74643fb24181f3aa0433c4b9c49e6bffd490b07b4138c283', [
  ['#if !BUILDFLAG(IS_WIN) && !BUILDFLAG(IS_LINUX) && !BUILDFLAG(IS_CHROMEOS)',
   `#if BUILDFLAG(IS_OHOS)
  skia::DefaultFontMgr();
#elif !BUILDFLAG(IS_WIN) && !BUILDFLAG(IS_LINUX) && !BUILDFLAG(IS_CHROMEOS)`]
])

stage('build/config/ohos/config.gni', 'e694f8ce119c0dd53cf050e3e9c9d58a02a67d0ecab2412094ca1d7618971216', [
  ['isolated_level = 0', 'isolated_level = 1']
])

stage('ohos/adapter/multiprocess/child_process_manager.cc', '6d5de2109e8264a19c482898d1b6fdb0ab26ccf7d5ab90c95eb456fd9e0b823a', [
  [' fallback to normal process.', ' refusing isolated launch.'],
  ['is_isolated = false;', 'return kInvalidPid;'],
  ['  child_pid = StartLegacyChildProcess(commands, fds_to_remap);',
   '  if (is_isolated) return kInvalidPid;\n  child_pid = StartLegacyChildProcess(commands, fds_to_remap);'],
  ['} else if (native_api_.SupportsStartChildProcess()) {',
   '} else if (!is_isolated && native_api_.SupportsStartChildProcess()) {'],
  ['entry_point.c_str(), process_name.c_str(), is_isolated, err);',
   `entry_point.c_str(), process_name.c_str(), is_isolated, err);
    if (is_isolated) return kInvalidPid;
  }
  if (is_isolated &&
      OH_Ability_ChildProcessConfigs_SetIsolationUid(configs, true) != NCP_NO_ERROR) {
    return kInvalidPid;`]
])

const evaluate = 'ResultExpr RendererProcessPolicy::EvaluateSyscall(int sysno) const {'
stage('sandbox/policy/linux/bpf_renderer_policy_linux.cc', '23811e68631e7252191bec420d297bcc8070448f6769984c83a39c0063e2749e', [
  ['#include <errno.h>', '#include <errno.h>\n#include <linux/sched.h>'],
  [evaluate, evaluate + `
#if BUILDFLAG(IS_OHOS) && defined(__aarch64__)
  switch (sysno) {
    case __NR_execve:
    case __NR_execveat:
    case __NR_ptrace:
    case __NR_process_vm_readv:
    case __NR_process_vm_writev:
    case __NR_connect:
    case __NR_openat:
      return Error(EPERM);
    case __NR_clone: {
      // OpenHarmony musl pthread_create uses CLONE_DETACHED as well.
      constexpr uint64_t kOhosThreadFlags =
          CLONE_VM | CLONE_FS | CLONE_FILES | CLONE_SIGHAND | CLONE_THREAD |
          CLONE_SYSVSEM | CLONE_SETTLS | CLONE_PARENT_SETTID |
          CLONE_CHILD_CLEARTID | CLONE_DETACHED;
      const Arg<uint64_t> flags(0);
      return If(flags == kOhosThreadFlags, Allow()).Else(Error(EPERM));
    }
#if defined(__NR_clone3)
    case __NR_clone3:
      return Error(ENOSYS);
#endif
    default:
      break;
  }
#endif`],
  ['.Default(BPFBasePolicy::EvaluateSyscall(sysno));',
   `#if BUILDFLAG(IS_OHOS)
          .Cases({PR_GET_NAME, PR_SET_NAME, PR_GET_DUMPABLE}, Allow())
          .Default(Error(EPERM));
#else
          .Default(BPFBasePolicy::EvaluateSyscall(sysno));
#endif`]
])

if (process.argv[2] === '--check-native') {
  for (const [path, text] of pending) console.log(sha(text), path)
  process.exit(0)
}

// Only the implementation files changed in the stable libxslt source directory.
const updates = [
  ['imports', 'bd4d61c12e7510cb43eabffdd0974eebd3307d5f918940138d67a04cc9d86a6a', 'a0bf65330494b5cf79feefe8c7b1dadbc789c56ec3e0bcae2d00f530f60ed0bf'],
  ['keys', '714903cd7471fdfc5f60e77873f30ef3216a9eab46945f5494abacfd765bdb70', '71a96f595831ddaafaa2fbc7c35bf881d57f394c0311feb21bac5fe60687c4dd'],
  ['pattern', '68791b0c8ed5caeb3f0041fb31baf0c3fbc7b2c6ecd32c7e75cc51276b55228a', '91734b507c0ffbf219b9b85e634b11a39c3a3c9a8c9cfe6f89d314a6f72f5362'],
  ['transform', '2e1847aaa8e04f7b032007e5642294466c0c0af9a787660f25cab54906124fe7', 'f173f1a40262a3d02a56b4cd9aca1f6881e7ea860fe8b7bd667f5bb6a3ebbc68'],
  ['xslt', '05f4809c7b92dce3f02a2f0471fef3484d2396b94de35cb1a79c72993e40b80d', '5e34494c7d395c0e2600bb14b6ca14aca5e45257a13c9b22f263df60f4cfc92d']
]
for (const [file, oldHash, newHash] of updates) {
  const path = 'third_party/libxslt/src/libxslt/' + file + '.c'
  assert.equal(sha(readFileSync(path)), oldHash, path)
  const bytes = execFileSync('curl', ['--proto', '=https', '-fsSL', '--retry', '3', '--max-time', '90',
    'https://raw.githubusercontent.com/chromium/chromium/' + stable + '/' + path])
  assert.equal(sha(bytes), newHash, path)
  pending.set(path, bytes)
}

for (const [path, content] of pending) {
  writeFileSync(path, content)
  assert.equal(sha(readFileSync(path)), sha(content))
  console.log(sha(content), path)
}
