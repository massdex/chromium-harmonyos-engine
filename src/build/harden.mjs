// Node 22+ and a clean ported Chromium checkout as working directory.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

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

for (const [path, content] of pending) {
  writeFileSync(path, content)
  assert.equal(sha(readFileSync(path)), sha(content))
  console.log(sha(content), path)
}
