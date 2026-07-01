package ratio_setting

import (
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type TimeSlot struct {
	Name       string   `json:"name"`
	Enabled    bool     `json:"enabled"`
	TimeRanges []string `json:"time_ranges"`
	Multiplier float64  `json:"multiplier"`
	Weekdays   []int    `json:"weekdays"`
	Timezone   string   `json:"timezone"`
}

type TimeSlotConfig map[string][]TimeSlot

var (
	timeSlotConfig   TimeSlotConfig
	timeSlotLoadLock sync.RWMutex
	timeSlotLoaded   bool
)

func loadTimeSlotConfig() {
	timeSlotLoadLock.Lock()
	defer timeSlotLoadLock.Unlock()
	if timeSlotLoaded {
		return
	}
	common.OptionMapRWMutex.RLock()
	val, ok := common.OptionMap["time_slot_pricing"]
	common.OptionMapRWMutex.RUnlock()
	if ok && val != "" {
		var cfg TimeSlotConfig
		if err := json.Unmarshal([]byte(val), &cfg); err == nil {
			timeSlotConfig = cfg
		}
	}
	if timeSlotConfig == nil {
		timeSlotConfig = make(TimeSlotConfig)
	}
	timeSlotLoaded = true
}

func InvalidateTimeSlotCache() {
	timeSlotLoadLock.Lock()
	defer timeSlotLoadLock.Unlock()
	timeSlotLoaded = false
}

func GetTimeSlotConfig() TimeSlotConfig {
	if !timeSlotLoaded {
		loadTimeSlotConfig()
	} else {
		timeSlotLoadLock.RLock()
		loaded := timeSlotLoaded
		timeSlotLoadLock.RUnlock()
		if !loaded {
			loadTimeSlotConfig()
		}
	}
	timeSlotLoadLock.RLock()
	defer timeSlotLoadLock.RUnlock()
	if timeSlotConfig == nil {
		return make(TimeSlotConfig)
	}
	return timeSlotConfig
}

func GetTimeSlotMultiplier(modelName string) float64 {
	slots, ok := GetTimeSlotConfig()[modelName]
	if !ok || len(slots) == 0 {
		return 1.0
	}

	now := time.Now()
	for _, slot := range slots {
		if !slot.Enabled {
			continue
		}
		if !matchWeekday(now, slot.Weekdays) {
			continue
		}
		tz := slot.Timezone
		if tz == "" {
			tz = "Asia/Shanghai"
		}
		loc, err := time.LoadLocation(tz)
		if err != nil {
			loc = time.UTC
		}
		localNow := now.In(loc)
		currentMinutes := localNow.Hour()*60 + localNow.Minute()
		for _, tr := range slot.TimeRanges {
			startMinutes, endMinutes, ok := parseTimeRange(tr)
			if !ok {
				continue
			}
			if isTimeInRange(currentMinutes, startMinutes, endMinutes) {
				if common.DebugEnabled {
					common.SysLog(fmt.Sprintf("time_slot: model=%s slot=%s multiplier=%.2f", modelName, slot.Name, slot.Multiplier))
				}
				return slot.Multiplier
			}
		}
	}
	return 1.0
}

func GetActiveTimeSlot(modelName string) (name string, multiplier float64) {
	slots, ok := GetTimeSlotConfig()[modelName]
	if !ok || len(slots) == 0 {
		return "", 1.0
	}

	now := time.Now()
	for _, slot := range slots {
		if !slot.Enabled {
			continue
		}
		if !matchWeekday(now, slot.Weekdays) {
			continue
		}
		tz := slot.Timezone
		if tz == "" {
			tz = "Asia/Shanghai"
		}
		loc, err := time.LoadLocation(tz)
		if err != nil {
			loc = time.UTC
		}
		localNow := now.In(loc)
		currentMinutes := localNow.Hour()*60 + localNow.Minute()
		for _, tr := range slot.TimeRanges {
			startMinutes, endMinutes, ok := parseTimeRange(tr)
			if !ok {
				continue
			}
			if isTimeInRange(currentMinutes, startMinutes, endMinutes) {
				return slot.Name, slot.Multiplier
			}
		}
	}
	return "", 1.0
}

func GetModelTimeSlots(modelName string) ([]TimeSlot, bool) {
	slots, ok := GetTimeSlotConfig()[modelName]
	return slots, ok
}

func matchWeekday(t time.Time, weekdays []int) bool {
	if len(weekdays) == 0 {
		return true
	}
	weekday := int(t.Weekday())
	for _, wd := range weekdays {
		if wd == weekday {
			return true
		}
	}
	return false
}

func parseTimeRange(tr string) (startMinutes, endMinutes int, ok bool) {
	tr = strings.TrimSpace(tr)
	parts := strings.Split(tr, "-")
	if len(parts) != 2 {
		return 0, 0, false
	}
	startParts := strings.Split(strings.TrimSpace(parts[0]), ":")
	endParts := strings.Split(strings.TrimSpace(parts[1]), ":")

	if len(startParts) < 2 || len(endParts) < 2 {
		return 0, 0, false
	}

	var startHour, startMin, endHour, endMin int
	_, err := fmt.Sscanf(strings.TrimSpace(parts[0]), "%d:%d", &startHour, &startMin)
	if err != nil {
		return 0, 0, false
	}
	_, err = fmt.Sscanf(strings.TrimSpace(parts[1]), "%d:%d", &endHour, &endMin)
	if err != nil {
		return 0, 0, false
	}

	return startHour*60 + startMin, endHour*60 + endMin, true
}

func isTimeInRange(currentMinutes, startMinutes, endMinutes int) bool {
	if startMinutes <= endMinutes {
		return currentMinutes >= startMinutes && currentMinutes < endMinutes
	}
	return currentMinutes >= startMinutes || currentMinutes < endMinutes
}
