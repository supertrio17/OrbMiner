; OrbMiner 1.8.7: one machine-wide application installation under Program Files.
; Electron settings, caches and logs remain in the user's writable AppData profile.
!macro customInit
  IfFileExists "$LOCALAPPDATA\Programs\OrbMiner\Uninstall OrbMiner.exe" 0 +3
    ExecWait '"$LOCALAPPDATA\Programs\OrbMiner\Uninstall OrbMiner.exe" /S'
    Sleep 500
  RMDir /r "$LOCALAPPDATA\orbminer-updater"
!macroend

!macro customInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OrbSniper"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OrbMiner"
  Delete "$SMPROGRAMS\Startup\OrbSniper.lnk"
  Delete "$SMPROGRAMS\Startup\OrbMiner.lnk"
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OrbMiner"
  Delete "$SMPROGRAMS\Startup\OrbMiner.lnk"
!macroend
