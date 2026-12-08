; OrbMiner 1.8.9: one per-user application installation without elevation.
; Application binaries live in LocalAppData; settings and logs stay in AppData.
!macro customInit
  ; Remove abandoned staging left by the earlier updater implementation.
  RMDir /r "$LOCALAPPDATA\orbminer-updater"
!macroend

!macro customInstall
  ; Remove previous portable startup entries before the app recreates its one
  ; stable OrbMiner entry, now pointing at the per-user executable.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OrbSniper"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OrbMiner"
  Delete "$SMPROGRAMS\Startup\OrbSniper.lnk"
  Delete "$SMPROGRAMS\Startup\OrbMiner.lnk"

  ; Best-effort cleanup of shared shortcuts from the old Program Files install.
  ; These Delete operations never invoke elevation; protected links may remain.
  Delete "$COMMONPROGRAMS\OrbMiner.lnk"
  Delete "$COMMONPROGRAMS\OrbMiner\OrbMiner.lnk"
  RMDir "$COMMONPROGRAMS\OrbMiner"
  Delete "$COMMONDESKTOP\OrbMiner.lnk"

  ; Start OrbMiner after a silent upgrade as well as after a first installation.
  Exec '"$INSTDIR\OrbMiner.exe"'
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OrbMiner"
  Delete "$SMPROGRAMS\Startup\OrbMiner.lnk"
!macroend
