; OrbMiner 1.8.12: remove the old 1.8.8 machine-wide Program Files installation
; before installing the single current-user copy. The old copy is protected by
; Windows, so its original uninstaller is launched with the runas verb. This
; requests UAC only while that legacy Program Files executable still exists.
; Settings and logs are kept in the user's AppData profile.

!ifndef BUILD_UNINSTALLER
Function RemoveLegacyMachineInstall
  Exch $R9

  IfFileExists "$R9\OrbMiner.exe" legacy_machine_found legacy_machine_done

legacy_machine_found:
  ; Reuse the old NSIS uninstaller so it also removes its all-users shortcuts
  ; and uninstall registration. runas is a no-op when already elevated.
  IfFileExists "$R9\Uninstall OrbMiner.exe" legacy_machine_uninstall legacy_machine_uninstaller_missing

legacy_machine_uninstall:
  ClearErrors
  ExecShellWait "runas" "$R9\Uninstall OrbMiner.exe" "/S" SW_HIDE
  IfErrors legacy_machine_uninstall_failed

  ; Never continue into a second installation if the old executable survived.
  IfFileExists "$R9\OrbMiner.exe" legacy_machine_uninstall_failed legacy_machine_done

legacy_machine_uninstaller_missing:
  MessageBox MB_ICONSTOP|MB_OK "A legacy OrbMiner executable was found in $R9, but its uninstaller is missing. The update has been cancelled to avoid leaving two versions installed."
  SetErrorLevel 2
  Abort

legacy_machine_uninstall_failed:
  MessageBox MB_ICONSTOP|MB_OK "Windows did not remove the old machine-wide OrbMiner copy in $R9. Approve the one-time Windows administrator prompt and try the update again. The update has been cancelled."
  SetErrorLevel 2
  Abort

legacy_machine_done:
  Pop $R9
FunctionEnd
!endif

!macro customInit
  ; v1.8.8 was installed for all users under Program Files. v1.8.9+ moved to
  ; LocalAppData, but the protected v1.8.8 copy and its all-users shortcut
  ; were intentionally left behind. Remove both known Program Files locations.
  Push "$PROGRAMFILES64\OrbMiner"
  Call RemoveLegacyMachineInstall
  Push "$PROGRAMFILES32\OrbMiner"
  Call RemoveLegacyMachineInstall

  ; Replace the previous per-user copy in place, without deleting AppData.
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
