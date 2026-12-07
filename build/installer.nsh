; OrbMiner uses one per-user installation path. Remove startup entries created
; by the old portable OrbSniper/OrbMiner builds so only the installed app can
; start at Windows sign-in. The installed app recreates its own entry after
; reading the migrated settings.json.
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
