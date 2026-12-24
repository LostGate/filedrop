//! Windows'un klasör seçme penceresi.
use std::path::{Path, PathBuf};
use windows::core::{Result, HSTRING};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::*;

/// Pencere kapanana kadar sürer; kendi iş parçacığında çağrılmalıdır. Vazgeçilirse `None`.
/// `owner` panelin penceresidir, seçici onun arkasında kalmaz.
pub fn folder(owner: isize, start: &Path) -> Option<PathBuf> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().ok()?;
        let picked = ask(HWND(owner as *mut _), start).ok();
        CoUninitialize();
        picked
    }
}

unsafe fn ask(owner: HWND, start: &Path) -> Result<PathBuf> {
    let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
    d.SetOptions(d.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)?;
    if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(start.as_os_str()), None) {
        let _ = d.SetFolder(&item);
    }
    d.Show(Some(owner))?;
    let name = d.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
    let path = name.to_string();
    CoTaskMemFree(Some(name.0 as *const _));
    Ok(PathBuf::from(path?))
}
