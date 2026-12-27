use super::*;
use super::icons::{
    downscale_rgba, expand_env_vars, extract_shell_appsfolder_local_path, icon_cache_filename,
    icon_source_path, normalize_shell_appsfolder_path, parse_url_icon, prune_unused_icons,
};
use super::process::{is_target_running, process_snapshot_for_targets, resolve_running, target_image_names, ProcessSnapshot};
use super::scan::{organize_store, should_skip, suggest_category};

    #[test]
    fn restores_launcher_backup_without_overwriting_the_backup_or_losing_the_damaged_file() {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join(STORE_FILE);
        let backup = dir.path().join(BACKUP_FILE);
        let original = serde_json::to_vec(&default_store()).unwrap();
        fs::write(&main, b"{broken").unwrap();
        fs::write(&backup, &original).unwrap();

        assert!(load_store(dir.path()).is_ok());
        assert_eq!(fs::read(&main).unwrap(), original);
        assert_eq!(fs::read(&backup).unwrap(), original);
        let retained = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|path| path.file_name().unwrap().to_string_lossy().starts_with("launcher-data.corrupt-"))
            .unwrap();
        assert_eq!(fs::read(retained).unwrap(), b"{broken");
    }

    #[test]
    fn refuses_to_initialize_over_broken_launcher_data_and_retries_after_repair() {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join(STORE_FILE);
        let backup = dir.path().join(BACKUP_FILE);
        fs::write(&main, b"bad main").unwrap();
        fs::write(&backup, b"bad backup").unwrap();
        let state = LauncherState::load(dir.path().to_path_buf());

        assert!(state.with_store(|_| Ok(())).is_err());
        assert_eq!(fs::read(&main).unwrap(), b"bad main");
        assert_eq!(fs::read(&backup).unwrap(), b"bad backup");
        fs::write(&backup, serde_json::to_vec(&default_store()).unwrap()).unwrap();
        assert!(state.with_store(|_| Ok(())).is_ok());
    }

    #[test]
    fn launcher_changes_are_not_committed_when_saving_fails() {
        let dir = tempfile::tempdir().unwrap();
        let original = default_store();
        persist_store(dir.path(), &original).unwrap();
        let state = LauncherState::load(dir.path().to_path_buf());
        state.with_store(|_| Ok(())).unwrap();
        let main = dir.path().join(STORE_FILE);
        let saved = fs::read(&main).unwrap();
        let backup = dir.path().join(BACKUP_FILE);
        fs::create_dir(&backup).unwrap();

        let rename = |store: &mut LauncherStore| {
            store.categories[0].name = "新版分类".into();
            Ok(())
        };
        assert!(state.edit(rename).is_err());
        assert!(state.with_store(|store| Ok(*store == original)).unwrap());
        assert_eq!(fs::read(main).unwrap(), saved);
        fs::remove_dir(&backup).unwrap();
        state.edit(rename).unwrap();
        assert_eq!(load_store(dir.path()).unwrap().categories[0].name, "新版分类");
        assert_eq!(fs::read(backup).unwrap(), saved);
    }

    #[test]
    fn desktop_icon_visibility_is_readable() {
        assert!(desktop_icons_visible().is_ok());
    }

    #[test]
    fn detects_the_current_process_and_rejects_missing_images() {
        let current = std::env::current_exe().unwrap();
        assert!(is_target_running(&current.display().to_string()));
        assert!(!is_target_running("C:/missing/definitely-not-running.exe"));
        assert!(!is_target_running("shell:AppsFolder/example"));
    }

    #[test]
    fn resolves_running_by_full_path_when_image_names_collide() {
        let mut snapshot = ProcessSnapshot::default();
        snapshot.processes.insert(
            "app.exe".into(),
            vec![
                Some("c:/tools/a/app.exe".into()),
                Some("c:/tools/b/app.exe".into()),
            ],
        );
        assert!(resolve_running("C:/Tools/B/App.exe", &snapshot));
        assert!(!resolve_running("C:/Tools/C/App.exe", &snapshot));
    }

    #[test]
    fn falls_back_to_the_image_name_when_the_process_path_is_unavailable() {
        let mut snapshot = ProcessSnapshot::default();
        snapshot.processes.insert("app.exe".into(), vec![None]);
        snapshot
            .processes
            .insert("other.exe".into(), vec![Some("c:/tools/other.exe".into())]);
        assert!(resolve_running("C:/Tools/C/App.exe", &snapshot));
        assert!(resolve_running("C:/Tools/Other.exe", &snapshot));
        assert!(!resolve_running("shell:AppsFolder/example", &snapshot));
    }

    #[test]
    fn launching_records_the_timestamp_and_ignores_unknown_items() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 }],
            items: vec![LauncherItem {
                id: "a".into(),
                name: "Keil".into(),
                path: "a.lnk".into(),
                args: String::new(),
                category_id: "study".into(),
                pinned: false,
                order: 0,
                last_launched_at: 0,
            }],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        assert!(mark_launched(&mut store, "a", 1_700_000_000_000));
        assert_eq!(store.items[0].last_launched_at, 1_700_000_000_000);
        assert!(!mark_launched(&mut store, "missing", 1));
        assert_eq!(store.items[0].last_launched_at, 1_700_000_000_000);
    }

    #[test]
    fn launching_persists_the_timestamp_without_touching_other_items() {        let dir = tempfile::tempdir().unwrap();
        let mut store = LauncherStore {
            version: STORE_VERSION,
            categories: vec![LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 }],
            items: vec![
                LauncherItem {
                    id: "a".into(),
                    name: "Keil".into(),
                    path: "a.lnk".into(),
                    args: String::new(),
                    category_id: "study".into(),
                    pinned: false,
                    order: 0,
                    last_launched_at: 0,
                },
                LauncherItem {
                    id: "b".into(),
                    name: "Steam".into(),
                    path: "b.lnk".into(),
                    args: String::new(),
                    category_id: "study".into(),
                    pinned: false,
                    order: 1,
                    last_launched_at: 5,
                },
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        assert!(mark_launched(&mut store, "a", 1234));
        persist_store(dir.path(), &store).unwrap();
        let loaded = load_store(dir.path()).unwrap();
        assert_eq!(loaded.items.iter().find(|item| item.id == "a").unwrap().last_launched_at, 1234);
        assert_eq!(loaded.items.iter().find(|item| item.id == "b").unwrap().last_launched_at, 5);
    }

    fn item(id: &str, name: &str, category: &str, order: i64) -> LauncherItem {
        LauncherItem {
            id: id.into(),
            name: name.into(),
            path: format!("{id}.lnk"),
            args: String::new(),
            category_id: category.into(),
            pinned: false,
            order,
            last_launched_at: 0,
        }
    }

    #[test]
    fn reorder_items_rewrites_orders_and_marks_the_category_manual() {
        let mut store = LauncherStore {
            version: STORE_VERSION,
            categories: vec![LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 }],
            items: vec![
                item("a", "Alpha", "study", 0),
                item("b", "Beta", "study", 1),
                item("c", "Gamma", "study", 2),
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        let ids: Vec<String> = vec!["c".into(), "a".into(), "b".into()];
        reorder_items(&mut store, "study", &ids).unwrap();
        assert!(store.manual_categories.iter().any(|id| id == "study"));
        assert_eq!(store.items.iter().find(|item| item.id == "c").unwrap().order, 0);
        assert_eq!(store.items.iter().find(|item| item.id == "a").unwrap().order, 1);
        assert_eq!(store.items.iter().find(|item| item.id == "b").unwrap().order, 2);
        assert_eq!(store.items.iter().find(|item| item.id == "b").unwrap().name, "Beta");
    }

    #[test]
    fn reorder_items_rejects_duplicates_foreign_items_and_unknown_categories() {
        let mut store = LauncherStore {
            version: STORE_VERSION,
            categories: vec![
                LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 },
                LauncherCategory { id: "music".into(), name: "音乐".into(), order: 1 },
            ],
            items: vec![
                item("a", "Alpha", "study", 0),
                item("b", "Beta", "study", 1),
                item("m", "Music", "music", 0),
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        let duplicate: Vec<String> = vec!["a".into(), "a".into()];
        assert!(reorder_items(&mut store, "study", &duplicate).is_err());
        let foreign: Vec<String> = vec!["a".into(), "m".into()];
        assert!(reorder_items(&mut store, "study", &foreign).is_err());
        let unknown: Vec<String> = vec!["missing".into()];
        assert!(reorder_items(&mut store, "study", &unknown).is_err());
        let other_category: Vec<String> = vec!["a".into()];
        assert!(reorder_items(&mut store, "nope", &other_category).is_err());
        assert!(store.manual_categories.is_empty());
    }

    #[test]
    fn moves_categories_before_a_target_or_to_the_end() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![
                LauncherCategory { id: "a".into(), name: "学习".into(), order: 0 },
                LauncherCategory { id: "b".into(), name: "音乐".into(), order: 1 },
                LauncherCategory { id: "c".into(), name: "工具".into(), order: 2 },
            ],
            items: Vec::new(),
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        assert!(move_category(&mut store, "c", Some("a")));
        assert_eq!(store.categories.iter().find(|category| category.id == "c").unwrap().order, 0);
        assert_eq!(store.categories.iter().find(|category| category.id == "a").unwrap().order, 1);
        assert!(move_category(&mut store, "c", None));
        assert_eq!(store.categories.iter().find(|category| category.id == "c").unwrap().order, 2);
        assert!(!move_category(&mut store, "missing", None));
    }

    #[test]
    fn deleting_a_category_moves_its_items_to_unfiled_by_default() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![
                LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 },
                LauncherCategory { id: "music".into(), name: "音乐".into(), order: 1 },
            ],
            items: vec![
                LauncherItem { id: "a".into(), name: "Keil".into(), path: "a.lnk".into(), args: String::new(), category_id: "study".into(), pinned: false, order: 0, last_launched_at: 0 },
                LauncherItem { id: "b".into(), name: "QQ音乐".into(), path: "b.lnk".into(), args: String::new(), category_id: "music".into(), pinned: false, order: 1, last_launched_at: 0 },
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        delete_category(&mut store, "study", None).unwrap();
        let unfiled = store
            .categories
            .iter()
            .find(|category| category.name == UNFILED_CATEGORY)
            .expect("未分类 should be created");
        assert_eq!(store.categories.len(), 2);
        assert_eq!(store.items.iter().find(|item| item.id == "a").unwrap().category_id, unfiled.id);
        assert_eq!(store.items.iter().find(|item| item.id == "b").unwrap().category_id, "music");
    }

    #[test]
    fn deleting_a_category_respects_an_explicit_target() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![
                LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 },
                LauncherCategory { id: "music".into(), name: "音乐".into(), order: 1 },
            ],
            items: vec![
                LauncherItem { id: "a".into(), name: "Keil".into(), path: "a.lnk".into(), args: String::new(), category_id: "study".into(), pinned: false, order: 0, last_launched_at: 0 },
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        delete_category(&mut store, "study", Some("music")).unwrap();
        assert_eq!(store.categories.len(), 1);
        assert_eq!(store.items[0].category_id, "music");
    }

    #[test]
    fn deleting_a_category_with_the_unfiled_sentinel_creates_unfiled() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![
                LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 },
                LauncherCategory { id: "music".into(), name: "音乐".into(), order: 1 },
            ],
            items: vec![
                LauncherItem { id: "a".into(), name: "Keil".into(), path: "a.lnk".into(), args: String::new(), category_id: "study".into(), pinned: false, order: 0, last_launched_at: 0 },
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        delete_category(&mut store, "study", Some(UNFILED_MOVE_TARGET)).unwrap();
        let unfiled = store
            .categories
            .iter()
            .find(|category| category.name == UNFILED_CATEGORY)
            .expect("未分类 should be created");
        assert_eq!(store.items[0].category_id, unfiled.id);
    }

    #[test]
    fn deleting_an_empty_category_does_not_create_unfiled() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![
                LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 },
                LauncherCategory { id: "music".into(), name: "音乐".into(), order: 1 },
            ],
            items: vec![
                LauncherItem { id: "b".into(), name: "QQ音乐".into(), path: "b.lnk".into(), args: String::new(), category_id: "music".into(), pinned: false, order: 0, last_launched_at: 0 },
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        delete_category(&mut store, "study", None).unwrap();
        assert_eq!(store.categories.len(), 1);
        assert_eq!(store.categories[0].id, "music");
    }

    #[test]
    fn deleting_unfiled_moves_items_to_another_category() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![
                LauncherCategory { id: "unfiled".into(), name: UNFILED_CATEGORY.into(), order: 0 },
                LauncherCategory { id: "music".into(), name: "音乐".into(), order: 1 },
            ],
            items: vec![
                LauncherItem { id: "a".into(), name: "Keil".into(), path: "a.lnk".into(), args: String::new(), category_id: "unfiled".into(), pinned: false, order: 0, last_launched_at: 0 },
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        delete_category(&mut store, "unfiled", None).unwrap();
        assert_eq!(store.categories.len(), 1);
        assert_eq!(store.items[0].category_id, "music");
    }

    #[test]
    fn icon_source_keeps_regular_paths_and_falls_back_for_unreadable_shortcuts() {
        assert_eq!(icon_source_path("C:/Apps/app.exe"), "C:/Apps/app.exe");
        assert_eq!(icon_source_path("C:/missing/app.lnk"), "C:/missing/app.lnk");
    }

    #[test]
    fn filters_windows_administration_and_documentation_shortcuts() {
        for name in [
            "Administrative Tools",
            "Command Prompt",
            "Component Services",
            "Computer Management",
            "Control Panel",
            "Developer Command Prompt for VS 2022",
            "Developer PowerShell for VS 2022",
            "Disk Cleanup",
            "Documentation for Desktop Bridge",
            "Windows SDK Documentation",
            "Release Notes",
            "Release Notes V9.88",
            "Git Release Notes",
            "Sample Desktop Apps",
            "Sample UWP Apps",
            "Tools for Desktop Apps",
            "Tools for UWP Apps",
            "Character Map",
            "Git FAQs (Frequently Asked Questions)",
            "iSCSI Initiator",
            "Memory Diagnostics Tool",
            "Node.js website",
            "ODBC Data Sources (32-bit)",
            "ODBC Data Sources (64-bit)",
            "Python 3.12 Manuals (64-bit)",
            "Python 3.12 Module Docs (64-bit)",
            "RecoveryDrive",
            "Run",
            "Security Configuration Management",
            "Settings",
            "Steps Recorder",
            "Task Scheduler",
            "TUTORIALS",
            "vctl 的命令提示符",
            "Windows App Cert Kit",
            "UM08001 (J-Link User Guide) V9.88",
            "UM08003 (J-Flash User Guide) V9.88",
            "Event Viewer",
            "dfrgui",
            "Remove J-Link V9.88",
            "Steam Support Center",
        ] {
            assert!(should_skip(name), "should filter {name}");
        }
    }

    #[test]
    fn keeps_regular_user_applications() {
        for name in ["Visual Studio Code", "Cursor", "Steam", "Realtek Audio Console"] {
            assert!(!should_skip(name), "should keep {name}");
        }
    }

    #[test]
    fn organize_removes_duplicate_names_and_keeps_the_pinned_copy() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![LauncherCategory { id: "study".into(), name: "学习".into(), order: 0 }],
            items: vec![
                LauncherItem { id: "plain".into(), name: "Steam".into(), path: "a.lnk".into(), args: String::new(), category_id: "study".into(), pinned: false, order: 0, last_launched_at: 0 },
                LauncherItem { id: "pinned".into(), name: "steam".into(), path: "b.lnk".into(), args: String::new(), category_id: "study".into(), pinned: true, order: 1, last_launched_at: 0 },
            ],
            imported_jianqi: false,
            manual_categories: Vec::new(),
        };
        let (removed, _) = organize_store(&mut store);
        assert_eq!(removed, 1);
        assert_eq!(store.items.len(), 1);
        assert_eq!(store.items[0].id, "pinned");
    }

    #[test]
    fn organizes_only_unfiled_items_and_removes_system_entries() {
        let mut store = LauncherStore {
            version: 1,
            categories: vec![
                LauncherCategory { id: "unfiled".into(), name: "未分类".into(), order: 0 },
                LauncherCategory { id: "manual".into(), name: "我的学习".into(), order: 1 },
            ],
            items: vec![
                LauncherItem { id: "system".into(), name: "Event Viewer".into(), path: "eventvwr.lnk".into(), args: String::new(), category_id: "unfiled".into(), pinned: false, order: 0, last_launched_at: 0 },
                LauncherItem { id: "code".into(), name: "Visual Studio Code".into(), path: "code.lnk".into(), args: String::new(), category_id: "unfiled".into(), pinned: false, order: 1, last_launched_at: 0 },
                LauncherItem { id: "notes".into(), name: "Obsidian".into(), path: "obsidian.lnk".into(), args: String::new(), category_id: "manual".into(), pinned: false, order: 2, last_launched_at: 0 },
            ],
            imported_jianqi: true,
            manual_categories: Vec::new(),
        };
        let (removed, classified) = organize_store(&mut store);
        assert_eq!((removed, classified), (1, 1));
        assert!(!store.items.iter().any(|item| item.id == "system"));
        let code = store.items.iter().find(|item| item.id == "code").unwrap();
        let notes = store.items.iter().find(|item| item.id == "notes").unwrap();
        assert_eq!(store.categories.iter().find(|category| category.id == code.category_id).unwrap().name, "开发");
        assert_eq!(notes.category_id, "manual");
    }

    #[test]
    fn suggests_useful_categories_without_splitting_known_apps() {
        assert_eq!(suggest_category("Visual Studio Code"), Some("开发"));
        assert_eq!(suggest_category("Claude"), Some("AI 工具"));
        assert_eq!(suggest_category("QQ音乐"), Some("音乐"));
        assert_eq!(suggest_category("Blender 5.2"), Some("设计"));
        assert_eq!(suggest_category("飞书"), Some("办公"));
        assert_eq!(suggest_category("Steam"), Some("游戏"));
        assert_eq!(suggest_category("ToDesk"), Some("工具"));
        assert_eq!(suggest_category("Obsidian"), Some("学习"));
        assert_eq!(suggest_category("J-Link RTT Viewer V9.88"), Some("J-Link"));
        assert_eq!(suggest_category("J-Flash V9.88"), Some("J-Link"));
        assert_eq!(suggest_category("Unknown App"), None);
    }

    #[test]
    fn process_filter_collects_only_exe_names_and_empty_targets_return_empty_snapshot() {
        let names = target_image_names([
            "C:/Apps/Code.exe",
            "shell:AppsFolder/demo",
            "https://example.com",
            "C:/Other/APP.EXE",
        ]);
        assert!(names.contains("code.exe"));
        assert!(names.contains("app.exe"));
        assert_eq!(names.len(), 2);

        let empty = process_snapshot_for_targets(["shell:AppsFolder/demo", "https://example.com"]);
        assert!(empty.processes.is_empty());

        let current = std::env::current_exe().unwrap();
        let current_str = current.display().to_string();
        let filtered = process_snapshot_for_targets([current_str.as_str()]);
        assert!(resolve_running(&current_str, &filtered));
    }

    #[test]
    fn prunes_only_orphaned_png_icon_cache_files() {
        let dir = tempfile::tempdir().unwrap();
        let cache_dir = dir.path().join("launcher-icons");
        fs::create_dir_all(&cache_dir).unwrap();
        let keep_source = dir.path().join("keep.exe").display().to_string();
        let keep_file = cache_dir.join(icon_cache_filename(&keep_source, &keep_source));
        let orphan_file = cache_dir.join("orphan-deadbeef.png");
        let note_file = cache_dir.join("readme.txt");
        fs::write(&keep_file, b"png1").unwrap();
        fs::write(&orphan_file, b"png2").unwrap();
        fs::write(&note_file, b"keep-non-png").unwrap();

        assert_eq!(prune_unused_icons(dir.path(), &[]), 0);
        assert!(orphan_file.exists());

        let removed = prune_unused_icons(dir.path(), &[(keep_source.clone(), keep_source)]);
        assert_eq!(removed, 1);
        assert!(keep_file.exists());
        assert!(!orphan_file.exists());
        assert!(note_file.exists());
    }

    #[test]
    fn preflight_missing_only_checks_local_paths() {
        assert!(can_preflight_missing("C:/Apps/Code.exe"));
        assert!(can_preflight_missing("C:/Links/App.lnk"));
        assert!(can_preflight_missing(
            "shell:AppsFolder\\C:\\Users\\demo\\AppData\\Local\\Programs\\WorkDaddy\\WorkDaddyLauncher.exe"
        ));
        assert!(!can_preflight_missing("shell:AppsFolder/demo"));
        assert!(!can_preflight_missing("shell:AppsFolder\\Claude_pzs8sxrjxfjjc!Claude"));
        assert!(!can_preflight_missing("https://claude.ai"));
        assert!(!can_preflight_missing("   "));
    }

    #[test]
    fn prune_missing_items_removes_dead_links_and_keeps_shell_and_existing() {
        let dir = tempfile::tempdir().unwrap();
        let live_exe = dir.path().join("live.exe");
        fs::write(&live_exe, b"exe").unwrap();
        let dead_lnk = dir.path().join("dead.lnk");
        let dead_shell_exe = format!(
            "shell:AppsFolder\\{}",
            dir.path().join("missing-workdaddy.exe").display()
        );
        let live_shell_exe = format!("shell:AppsFolder\\{}", live_exe.display());

        let mut store = LauncherStore {
            version: 1,
            categories: vec![LauncherCategory { id: "apps".into(), name: "应用".into(), order: 0 }],
            items: vec![
                LauncherItem { id: "live".into(), name: "Live".into(), path: live_exe.to_string_lossy().into_owned(), args: String::new(), category_id: "apps".into(), pinned: false, order: 0, last_launched_at: 0 },
                LauncherItem { id: "dead".into(), name: "Dead".into(), path: dead_lnk.to_string_lossy().into_owned(), args: String::new(), category_id: "apps".into(), pinned: false, order: 1, last_launched_at: 0 },
                LauncherItem { id: "shell".into(), name: "Claude".into(), path: "shell:AppsFolder\\Claude".into(), args: String::new(), category_id: "apps".into(), pinned: false, order: 2, last_launched_at: 0 },
                LauncherItem { id: "dead-shell-exe".into(), name: "WorkDaddy".into(), path: dead_shell_exe, args: String::new(), category_id: "apps".into(), pinned: false, order: 3, last_launched_at: 0 },
                LauncherItem { id: "live-shell-exe".into(), name: "LiveShell".into(), path: live_shell_exe, args: String::new(), category_id: "apps".into(), pinned: false, order: 4, last_launched_at: 0 },
            ],
            imported_jianqi: true,
            manual_categories: Vec::new(),
        };

        let removed = prune_missing_items(&mut store);
        assert_eq!(removed, 2);
        assert_eq!(store.items.len(), 3);
        assert!(store.items.iter().any(|item| item.id == "live"));
        assert!(store.items.iter().any(|item| item.id == "shell"));
        assert!(store.items.iter().any(|item| item.id == "live-shell-exe"));
    }

    #[test]
    fn extracts_local_path_from_shell_appsfolder_wrapper_only() {
        assert_eq!(
            extract_shell_appsfolder_local_path("shell:AppsFolder\\C:\\Apps\\Tool.exe"),
            Some("C:\\Apps\\Tool.exe")
        );
        assert_eq!(
            extract_shell_appsfolder_local_path("SHELL:appsfolder\\D:/Tools/App.exe"),
            Some("D:/Tools/App.exe")
        );
        assert_eq!(
            extract_shell_appsfolder_local_path("shell:AppsFolder\\ByteDance.TraeCN"),
            None
        );
        assert_eq!(
            extract_shell_appsfolder_local_path("shell:AppsFolder\\\\Claude_pzs8sxrjxfjjc!Claude"),
            None
        );
        assert_eq!(
            extract_shell_appsfolder_local_path("shell:AppsFolder\\\\C:\\Apps\\Tool.exe"),
            Some("C:\\Apps\\Tool.exe")
        );
        assert_eq!(
            normalize_shell_appsfolder_path("shell:AppsFolder\\\\Claude_pzs8sxrjxfjjc!Claude"),
            Some("shell:AppsFolder\\Claude_pzs8sxrjxfjjc!Claude".to_string())
        );
        assert_eq!(
            normalize_shell_appsfolder_path("SHELL:appsfolder/Anysphere.Cursor"),
            Some("shell:AppsFolder\\Anysphere.Cursor".to_string())
        );
        assert_eq!(normalize_shell_appsfolder_path("C:\\Apps\\Tool.exe"), None);
        assert_eq!(extract_shell_appsfolder_local_path("C:\\Apps\\Tool.exe"), None);
    }

    #[test]
    fn expands_windows_style_env_vars_in_icon_locations() {
        std::env::set_var("STUDY_BOARD_TEST_DIR", "C:\\TestRoot");
        assert_eq!(
            expand_env_vars("%STUDY_BOARD_TEST_DIR%\\app.ico"),
            "C:\\TestRoot\\app.ico"
        );
        assert_eq!(
            expand_env_vars("%study_board_test_dir%\\app.ico"),
            "C:\\TestRoot\\app.ico"
        );
        assert_eq!(
            expand_env_vars("%NONEXISTENT_VAR_999%\\app.ico"),
            "%NONEXISTENT_VAR_999%\\app.ico"
        );
    }

    #[test]
    fn parses_url_shortcut_icon_file_and_index() {
        let dir = tempfile::tempdir().unwrap();
        let url_file = dir.path().join("demo.url");
        fs::write(
            &url_file,
            "[InternetShortcut]\r\nURL=https://example.com\r\nIconFile=C:\\Icons\\demo.ico\r\nIconIndex=2\r\n",
        )
        .unwrap();
        assert_eq!(
            parse_url_icon(&url_file.to_string_lossy()),
            Some(("C:\\Icons\\demo.ico".to_string(), 2))
        );
    }

    #[test]
    fn downscales_oversized_rgba_icons_preserving_color_and_bounds() {
        let src = vec![200u8; 256 * 256 * 4];
        let (w, h, out) = downscale_rgba(256, 256, &src, 96);
        assert_eq!((w, h), (96, 96));
        assert_eq!(out.len(), 96 * 96 * 4);
        assert_eq!(&out[0..4], &[200, 200, 200, 200]);

        let small = vec![100u8; 48 * 48 * 4];
        let (sw, sh, sout) = downscale_rgba(48, 48, &small, 96);
        assert_eq!((sw, sh), (48, 48));
        assert_eq!(sout, small);
    }
